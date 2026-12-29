import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Logger } from '@nestjs/common';
import { heicToJpeg } from '@/common/utils/heic-decode.util';

// The real child process, started with a preload that watches its writes to
// /proc/self/oom_score_adj (and, when asked, makes them fail). A test may
// change the job the child is given.
const preloaded = vi.hoisted(() => ({
  script: '',
  envKeys: [] as string[],
  sent: {} as Record<string, unknown>,
  change: {} as Record<string, unknown>,
}));
vi.mock('node:child_process', async importOriginal => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  return {
    ...actual,
    spawn: (command: string, args: string[], options: { env: NodeJS.ProcessEnv }) => {
      preloaded.envKeys = Object.keys(options.env);
      preloaded.sent = JSON.parse(String(options.env.HEIC_JOB));
      return actual.spawn(command, args, {
        ...options,
        env: {
          HEIC_JOB: JSON.stringify({ ...preloaded.sent, ...preloaded.change }),
          NODE_OPTIONS: `--require ${preloaded.script}`,
          OOM_LOG: process.env.OOM_LOG,
          OOM_FAIL: process.env.OOM_FAIL,
        },
      });
    },
  };
});

const FIXTURE = path.join(__dirname, '../../../fixtures/images/acme-receipt.heic');

const PRELOAD = `
const fs = require('node:fs');
const write = fs.writeFileSync;
const log = process.env.OOM_LOG;
const seen = [];
fs.writeFileSync = function (file, ...rest) {
  if (file === '/proc/self/oom_score_adj') {
    seen.push('tried ' + rest[0]);
    if (process.env.OOM_FAIL) throw Object.assign(new Error('denied'), { code: 'EACCES' });
  }
  return write.call(this, file, ...rest);
};
process.on('exit', () => {
  let now = 'no /proc';
  try { now = fs.readFileSync('/proc/self/oom_score_adj', 'utf8').trim(); } catch {}
  write(log, JSON.stringify({ seen, now }));
});
`;

describe('heicToJpeg, the child process', () => {
  let dir: string;
  let log: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heic-child-'));
    log = path.join(dir, 'oom.json');
    preloaded.script = path.join(dir, 'preload.js');
    fs.writeFileSync(preloaded.script, PRELOAD);
    process.env.OOM_LOG = log;
  });

  afterEach(() => {
    delete process.env.OOM_LOG;
    delete process.env.OOM_FAIL;
    preloaded.change = {};
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const job = () => ({
    source: FIXTURE,
    target: path.join(dir, 'receipt.jpg'),
    maxPixels: 25_000_000,
    longEdge: 4096,
    quality: 88,
  });

  it('offers itself to the kernel first when memory runs out, then converts', async () => {
    const converted = await heicToJpeg(job());

    expect(converted).toMatchObject({ kind: 'jpeg', width: 480, height: 640 });
    const watched = JSON.parse(fs.readFileSync(log, 'utf8'));
    expect(watched.seen).toEqual(['tried 1000']);
    if (fs.existsSync('/proc/self/oom_score_adj')) expect(watched.now).toBe('1000');
    // None of the backend's settings or secrets go with it.
    expect(preloaded.envKeys).toEqual(['HEIC_JOB']);
  }, 30_000);

  it('converts all the same when it cannot', async () => {
    process.env.OOM_FAIL = '1';

    const converted = await heicToJpeg(job());

    expect(converted).toMatchObject({ kind: 'jpeg', width: 480, height: 640 });
    expect(JSON.parse(fs.readFileSync(log, 'utf8')).seen).toEqual(['tried 1000']);
  }, 30_000);

  describe('what it answers and logs when a photo is not converted', () => {
    const IMAGES = path.join(__dirname, '../../../fixtures/images');
    let warn: ReturnType<typeof vi.spyOn>;
    const logged = () => warn.mock.calls.map(([message]) => String(message)).join('\n');

    beforeEach(() => {
      warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    });

    afterEach(() => warn.mockRestore());

    // A stand-in decoder giving one 2 × 2 picture, whose decode runs `body`.
    const decoder = (body: string) => {
      const file = path.join(dir, `decoder-${randomUUID()}.js`);
      fs.writeFileSync(
        file,
        `module.exports = { all: async () => [{ width: 2, height: 2, decode: async () => { ${body} } }] };`,
      );
      return file;
    };
    const MEMORY = 'const memory = new WebAssembly.Memory({ initial: 1, maximum: 1000 });';
    const OVER = 'try { memory.grow(100); } catch {}'; // past a ceiling of 8 pages
    const UNDER = 'memory.grow(1);';
    const PICTURE = 'return { width: 2, height: 2, data: new Uint8ClampedArray(16) };';
    const BROKEN = "throw new Error('broken stream');";

    it('says the server failed, with the reason, when its tools cannot load', async () => {
      preloaded.change = { sharp: path.join(dir, 'no-such-module.js') };

      expect(await heicToJpeg(job())).toEqual({ kind: 'failed' });
      expect(logged()).toMatch(
        /not converted: the converter failed while loading its tools \(MODULE_NOT_FOUND\) after \d+ ms, peak memory \d+ MB/,
      );
    }, 30_000);

    it('says the server failed when the JPEG cannot be written', async () => {
      const converted = await heicToJpeg({ ...job(), target: path.join(dir, 'missing', 'receipt.jpg') });

      expect(converted).toEqual({ kind: 'failed' });
      expect(logged()).toMatch(/the converter failed while writing the JPEG .* peak memory \d+ MB/);
      expect(logged()).not.toContain(dir);
    }, 30_000);

    it("refuses a photo that needs more than the decoder's memory, as too large for the server", async () => {
      // 67 megapixels (allowed through here) need far more than 64 MB to decode.
      preloaded.change = { memoryCeiling: 64 * 1024 * 1024 };
      const grid = { ...job(), source: path.join(IMAGES, 'black-grid-8192.heic'), maxPixels: 100_000_000 };

      expect(await heicToJpeg(grid)).toEqual({ kind: 'over-memory' });
      expect(preloaded.sent.memoryCeiling).toBe(512 * 1024 * 1024);
      expect(logged()).toMatch(
        /refused: it needed more than the decoder's 512 MB after \d+ ms, peak memory \d+ MB/,
      );
    }, 30_000);

    it.each([
      ['a smaller request then granted, and the picture decoded', [OVER, UNDER, PICTURE], 'jpeg'],
      ['a smaller request then granted, and the stream broken', [OVER, UNDER, BROKEN], 'unreadable'],
      ['no more memory, and the decode failing for it', [OVER, BROKEN], 'over-memory'],
      ['no request refused, and the stream broken', [UNDER, BROKEN], 'unreadable'],
    ])('blames the memory ceiling only when the decode fails for it: %s', async (_, steps, kind) => {
      preloaded.change = { decoder: decoder([MEMORY, ...steps].join(' ')), memoryCeiling: 8 * 65536 };

      expect(await heicToJpeg(job())).toMatchObject({ kind });
      expect(logged().includes('refused')).toBe(kind === 'over-memory');
    }, 30_000);

    it('logs the peak memory of a converter stopped midway, as it was before it stopped', async () => {
      // 200 MB held, then killed: its own figure goes with it.
      preloaded.change = {
        decoder: decoder(
          "globalThis.held = Buffer.alloc(200 * 1024 * 1024, 1); setTimeout(() => process.kill(process.pid, 'SIGKILL'), 700); return new Promise(() => {});",
        ),
      };

      expect(await heicToJpeg(job())).toEqual({ kind: 'failed' });
      const peak = /stopped without an answer \(SIGKILL\) after \d+ ms, peak memory (\d+) MB/.exec(logged());
      expect(Number(peak?.[1])).toBeGreaterThanOrEqual(200);
    }, 30_000);
  });
});
