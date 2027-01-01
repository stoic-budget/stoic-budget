import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Logger } from '@nestjs/common';
import sharp from 'sharp';
import { onePhotoAtATime } from '@/common/utils/one-photo-at-a-time.util';
import { MODEL_FILES } from '@/common/utils/photo-reader/models';
import { photoReaderReady, readPhoto } from '@/common/utils/photo-reader/read-photo';

// The real child process with a stand-in for the library, whose models are not in the repository.
const child = vi.hoisted(() => ({
  fake: {} as Record<string, unknown>,
  sent: {} as Record<string, string | undefined>,
  pid: undefined as number | undefined,
}));
vi.mock('node:child_process', async importOriginal => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  const preload = `${process.cwd()}/@tests/support/fake-onnxruntime.js`;
  return {
    ...actual,
    spawn: (command: string, args: string[], options: { env: NodeJS.ProcessEnv }) => {
      child.sent = options.env;
      const started = actual.spawn(command, args, {
        ...options,
        env: {
          ...options.env,
          NODE_OPTIONS: `--require ${preload}`,
          FAKE_ORT: JSON.stringify(child.fake),
        },
      });
      child.pid = started.pid;
      return started;
    },
  };
});

const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,-';
/** What the picture says: a name and a price on each row. */
const TEXTS = ['Wireless Buds', '40.00', 'Charging Case', '10.00', 'TOTAL', '50.00'];

/** White paper with a dark bar where each text is; its grey says which one. */
function picture(extra = ''): Promise<Buffer> {
  const bars = TEXTS.map((_, i) => {
    const grey = 10 + 20 * i;
    const [x, width] = i % 2 ? [300, 80] : [20, 200];
    return `<rect x="${x}" y="${20 + 80 * Math.floor(i / 2)}" width="${width}" height="32" fill="rgb(${grey},${grey},${grey})"/>`;
  });
  const svg = `<svg width="416" height="256"><rect width="416" height="256" fill="#fff"/>${bars.join('')}${extra}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

describe('reading a photo in a process of its own', () => {
  let dir: string;
  let image: Buffer;
  let warn: ReturnType<typeof vi.spyOn>;
  const previous = process.env.RECEIPT_OCR_MODELS_PATH;
  const logged = () => warn.mock.calls.map(([message]: unknown[]) => String(message));

  beforeAll(async () => {
    image = await picture();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'photo-reader-'));
    for (const file of MODEL_FILES) {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(
        path.join(dir, file),
        file.endsWith('.yml') ? `character_dict:\n${[...CHARS].map(c => `- ${c}`).join('\n')}\n` : '',
      );
    }
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
  beforeEach(() => {
    process.env.RECEIPT_OCR_MODELS_PATH = dir;
    child.fake = { texts: TEXTS, log: path.join(dir, 'env.json') };
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    warn.mockRestore();
    if (previous === undefined) delete process.env.RECEIPT_OCR_MODELS_PATH;
    else process.env.RECEIPT_OCR_MODELS_PATH = previous;
  });

  it('gives each line of text with its place', async () => {
    const reading = await readPhoto(image);

    expect(reading).toMatchObject({ kind: 'read', height: 256 });
    const boxes = reading.kind === 'read' ? reading.boxes : [];
    expect(boxes.map(box => box.t).sort()).toEqual([...TEXTS].sort());
    const [x, y] = boxes.find(box => box.t === 'TOTAL')?.q[0] ?? [];
    expect(x).toBeLessThan(20);
    expect(y).toBeGreaterThan(140);
  }, 60_000);

  it('reads past a stamp set at 45 degrees', async () => {
    const stamp = '<rect x="236" y="90" width="36" height="36" fill="rgb(150,150,150)" transform="rotate(-45 254 108)"/>';
    const reading = await readPhoto(await picture(stamp));

    const boxes = reading.kind === 'read' ? reading.boxes : [];
    expect(boxes.map(box => box.t)).toEqual(expect.arrayContaining(TEXTS));
  }, 60_000);

  it('turns telemetry off before the library loads, and hands over none of the settings', async () => {
    process.env.JWT_SECRET ??= 'not-for-the-child';
    await readPhoto(image);

    const seen = JSON.parse(fs.readFileSync(path.join(dir, 'env.json'), 'utf8'));
    expect(seen.ORT_DISABLE_TELEMETRY).toBe('1');
    expect(seen.JWT_SECRET).toBeUndefined();
    expect(Object.keys(child.sent).sort()).toEqual(['ORT_DISABLE_TELEMETRY', 'PHOTO_JOB']);
  }, 60_000);

  it('says a script it cannot read surely is unsupported, and an empty picture blank', async () => {
    child.fake = { texts: TEXTS, sure: 0.6 };
    expect(await readPhoto(image)).toEqual({ kind: 'unsupported' });

    const paper = { width: 416, height: 256, channels: 3 as const, background: '#fff' };
    expect(await readPhoto(await sharp({ create: paper }).png().toBuffer())).toEqual({
      kind: 'blank',
    });
  }, 60_000);

  it.each([
    ['killed, as the kernel does when memory runs out', 'die', /stopped without an answer \(SIGKILL\)/],
    ['crashed', 'crash', /stopped without an answer \(SIG/],
    ['gone without a word', 'exit', /stopped without an answer \(exit 0\)/],
    ['broken inside the library', 'throw', /failed while finding the text \(bad allocation\)/],
  ])('is not read when its process is %s, and the next photo is', async (_case, then, message) => {
    child.fake = { texts: TEXTS, then };
    expect(await readPhoto(image)).toEqual({ kind: 'failed' });
    expect(logged().join('\n')).toMatch(message);

    child.fake = { texts: TEXTS };
    expect(await readPhoto(image)).toMatchObject({ kind: 'read' });
  }, 60_000);

  it('stops a read that hangs, and its process with it', async () => {
    child.fake = { texts: TEXTS, then: 'hang' };
    child.pid = undefined;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const reading = readPhoto(image);
    await vi.waitFor(() => expect(child.pid).toBeDefined());
    vi.advanceTimersByTime(120_000);

    expect(await reading).toEqual({ kind: 'failed' });
    expect(logged().join('\n')).toMatch(/timed out at 120 s/);
    expect(() => process.kill(child.pid as number, 0)).toThrow();
  }, 60_000);

  it('leaves a picture format it cannot open to Tesseract, and a broken picture unread', async () => {
    expect(await readPhoto(Buffer.from('BM, a bitmap say'))).toEqual({ kind: 'unsupported' });
    expect(await readPhoto(image.subarray(0, 200))).toEqual({ kind: 'failed' });
  }, 60_000);

  it('leaves photos to Tesseract where the library does not load, said once', async () => {
    child.fake = { missing: true };
    expect(await readPhoto(image)).toEqual({ kind: 'unavailable' });
    expect(await readPhoto(image)).toEqual({ kind: 'unavailable' });
    expect(logged().filter(line => line.includes('ERR_DLOPEN_FAILED'))).toHaveLength(1);
  }, 60_000);

  it('reads one photo at a time, and waits for whatever else holds a photo', async () => {
    let done = () => {};
    const other = onePhotoAtATime(() => new Promise<void>(resolve => (done = resolve)));
    child.pid = undefined;
    const first = readPhoto(image);
    const second = readPhoto(image);
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(child.pid).toBeUndefined();

    done();
    await other;
    await vi.waitFor(() => expect(child.pid).toBeDefined());
    const reading = child.pid;
    await first;
    expect(child.pid).toBe(reading);
    await second;
    expect(child.pid).not.toBe(reading);
  }, 60_000);

  it.runIf(process.platform === 'linux')('is the first process to go when memory runs out', async () => {
    await readPhoto(image);
    expect(JSON.parse(fs.readFileSync(`${path.join(dir, 'env.json')}`, 'utf8')).oomScoreAdj).toBe('1000');
  }, 60_000);

  it('says once that the models are missing', () => {
    expect(photoReaderReady()).toBe(true);
    process.env.RECEIPT_OCR_MODELS_PATH = path.join(dir, 'nowhere');

    expect(photoReaderReady()).toBe(false);
    expect(photoReaderReady()).toBe(false);
    expect(logged().filter(line => line.includes('Tesseract'))).toHaveLength(1);
  });
});

describe('where the library is loaded', () => {
  const SRC = path.join(process.cwd(), 'src');
  const sources = fs
    .readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .filter(file => /\.tsx?$/.test(file))
    .map(file => ({ file, text: fs.readFileSync(path.join(SRC, file), 'utf8') }));

  it('is only the child process', () => {
    const loads = /(?:import|require)\(\s*'onnxruntime-node'|^import (?!type).*'onnxruntime-node'/m;
    expect(sources.filter(({ text }) => loads.test(text)).map(({ file }) => file)).toEqual([
      'common/utils/photo-reader/photo-reader.child.ts',
    ]);
    const importsChild = /from '[^']*photo-reader\.child'/;
    expect(sources.filter(({ text }) => importsChild.test(text))).toEqual([]);
  });

  it('is not the backend, which has every receipt reader loaded here', () => {
    const script = `
      require('./src/modules/parsing/services/universal-extractor.service');
      const loaded = Object.keys(require.cache);
      console.log(JSON.stringify({
        reader: loaded.some(file => file.includes('read-photo')),
        library: loaded.some(file => file.includes('onnxruntime')),
      }));`;
    const out = execFileSync(
      process.execPath,
      ['-r', 'ts-node/register/transpile-only', '-r', 'reflect-metadata', '-e', script],
      { encoding: 'utf8' },
    );
    expect(JSON.parse(out.trim().split('\n').at(-1) ?? '')).toEqual({
      reader: true,
      library: false,
    });
  }, 120_000);
});
