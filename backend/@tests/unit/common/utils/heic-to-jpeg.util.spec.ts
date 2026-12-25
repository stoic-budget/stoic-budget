import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import sharp from 'sharp';
import { heicToJpeg } from '@/common/utils/heic-decode.util';
import {
  heicOriginalOf,
  jpegFromHeic,
  MAX_HEIC_WAITING,
  withHeicOriginals,
} from '@/common/utils/heic-to-jpeg.util';

// The real converter (a child process per photo), watched: which photos reach it, and when.
vi.mock('@/common/utils/heic-decode.util', async importOriginal => {
  const actual = await importOriginal<typeof import('@/common/utils/heic-decode.util')>();
  return { ...actual, heicToJpeg: vi.fn(actual.heicToJpeg) };
});

// An invented 480×640 receipt ("ACME Store", "Wireless Buds 12.50"), encoded with heif-enc.
const FIXTURE = path.join(__dirname, '../../../fixtures/images/acme-receipt.heic');
const fixtureBytes = fs.readFileSync(FIXTURE);

function upload(dir: string, name: string, bytes: Buffer, mimetype: string): Express.Multer.File {
  const filename = `${randomUUID()}${path.extname(name) || '.bin'}`;
  const filePath = path.join(dir, filename);
  fs.writeFileSync(filePath, bytes);
  return {
    fieldname: 'file',
    originalname: name,
    encoding: '7bit',
    mimetype,
    size: bytes.length,
    destination: dir,
    filename,
    path: filePath,
    buffer: Buffer.alloc(0),
    stream: undefined as never,
  };
}

const refusedWith = (code: string) =>
  expect.objectContaining({ response: expect.objectContaining({ code }) });

describe('jpegFromHeic', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heic-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    vi.mocked(heicToJpeg).mockClear();
  });

  it('turns a HEIC photo into a JPEG beside it and keeps the photo as it was sent', async () => {
    const file = upload(dir, 'IMG_0001.HEIC', fixtureBytes, 'image/heic');
    const sentPath = file.path;

    await jpegFromHeic(file);

    expect(file).toMatchObject({ mimetype: 'image/jpeg', originalname: 'IMG_0001.jpg' });
    expect(path.dirname(file.path)).toBe(dir);
    expect(file.path).toMatch(/\.jpg$/);
    const jpeg = fs.readFileSync(file.path);
    expect(file.size).toBe(jpeg.length);
    const { format, width, height } = await sharp(jpeg).metadata();
    expect({ format, width, height }).toEqual({ format: 'jpeg', width: 480, height: 640 });

    expect(heicOriginalOf(file)).toEqual({
      path: sentPath,
      filename: path.basename(sentPath),
      originalname: 'IMG_0001.HEIC',
      mimetype: 'image/heic',
      size: fixtureBytes.length,
    });
    expect(fs.readFileSync(sentPath).equals(fixtureBytes)).toBe(true);
    expect(withHeicOriginals([file]).map(each => each.path)).toEqual([file.path, sentPath]);
  });

  it('finds a HEIC photo by its bytes when it came with a vague type and no extension', async () => {
    const file = upload(dir, 'photo', fixtureBytes, 'application/octet-stream');

    await jpegFromHeic(file);

    expect(file).toMatchObject({ mimetype: 'image/jpeg', originalname: 'photo.jpg' });
    expect(heicOriginalOf(file)?.mimetype).toBe('image/heic');
  });

  it('leaves any other file as it is, a GIF named .heic included', async () => {
    const gif = Buffer.from('GIF89a\x01\x00\x01\x00', 'latin1');
    const file = upload(dir, 'IMG_0002.heic', gif, 'image/heic');
    const before = { ...file };

    await jpegFromHeic(file);

    expect(file).toEqual(before);
    expect(heicOriginalOf(file)).toBeNull();
  });

  it('refuses a damaged HEIC photo with a plain reason and removes it', async () => {
    const file = upload(dir, 'IMG_0003.HEIC', fixtureBytes.subarray(0, 400), 'image/heic');

    await expect(jpegFromHeic(file)).rejects.toEqual(refusedWith('FILE_HEIC_UNSUPPORTED'));
    expect(fs.existsSync(file.path)).toBe(false);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it('refuses a HEIC photo over the size limit, naming its size and the limit', async () => {
    const file = upload(dir, 'IMG_0004.HEIC', fixtureBytes, 'image/heic');

    // 480 × 640 is 0.3 megapixels.
    const refusal = await jpegFromHeic(file, 0.25).catch((error: unknown) => error);

    expect(refusal).toEqual(refusedWith('FILE_HEIC_TOO_LARGE'));
    expect(refusal).toMatchObject({
      response: {
        params: { megapixels: 0.3, limit: 0.25 },
        message: expect.stringContaining('0.3 megapixels'),
      },
    });
    expect(fs.existsSync(file.path)).toBe(false);
  });

  it('turns one file only once', async () => {
    const file = upload(dir, 'IMG_0005.HEIC', fixtureBytes, 'image/heic');
    await jpegFromHeic(file);
    const converted = { ...file };

    await jpegFromHeic(file);

    expect(file).toEqual(converted);
    expect(fs.readdirSync(dir)).toHaveLength(2);
  });

  it('scales a photo wider than 4096 px down to 4096 on its long side', async () => {
    const wide = fs.readFileSync(path.join(path.dirname(FIXTURE), 'black-5000x200.heic'));
    const file = upload(dir, 'IMG_0006.HEIC', wide, 'image/heic');

    await jpegFromHeic(file);

    const { width, height } = await sharp(file.path).metadata();
    expect({ width, height }).toEqual({ width: 4096, height: 164 });
  });

  it('refuses a grid over the limit by its real size, before the decoder sees it', async () => {
    const grid = fs.readFileSync(path.join(path.dirname(FIXTURE), 'black-grid-8192.heic'));
    const file = upload(dir, 'IMG_0007.HEIC', grid, 'image/heic');

    const refusal = await jpegFromHeic(file).catch((error: unknown) => error);

    expect(refusal).toMatchObject({ response: { params: { megapixels: 67.1, limit: 25 } } });
    expect(heicToJpeg).not.toHaveBeenCalled();
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it('refuses a grid whose header says 1000 × 1000 over an 8192 × 8192 canvas, decoding nothing', async () => {
    const lie = fs.readFileSync(path.join(path.dirname(FIXTURE), 'black-grid-8192-header-1000.heic'));
    const file = upload(dir, 'IMG_0008.HEIC', lie, 'image/heic');

    await expect(jpegFromHeic(file)).rejects.toEqual(refusedWith('FILE_HEIC_UNSUPPORTED'));
    expect(heicToJpeg).not.toHaveBeenCalled();
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it('turns one photo at a time, from reading it to the finished JPEG', async () => {
    const files = [1, 2, 3].map(n => upload(dir, `IMG_01${n}.HEIC`, fixtureBytes, 'image/heic'));
    const finishedWhenDecodeStarted: number[] = [];
    vi.mocked(heicToJpeg).mockImplementation(async (...args) => {
      finishedWhenDecodeStarted.push(files.filter(f => f.mimetype === 'image/jpeg').length);
      const actual = await vi.importActual<typeof import('@/common/utils/heic-decode.util')>(
        '@/common/utils/heic-decode.util',
      );
      return actual.heicToJpeg(...args);
    });

    await Promise.all(files.map(file => jpegFromHeic(file)));

    // Each decode starts only once the photo before it is a JPEG on disk.
    expect(finishedWhenDecodeStarted).toEqual([0, 1, 2]);
    vi.mocked(heicToJpeg).mockReset();
  }, 60_000);

  it('refuses a photo past the queue with "busy", and removes it', async () => {
    let release = () => {};
    const gate = new Promise<void>(resolve => {
      release = resolve;
    });
    vi.mocked(heicToJpeg).mockImplementation(async (...args) => {
      await gate;
      const actual = await vi.importActual<typeof import('@/common/utils/heic-decode.util')>(
        '@/common/utils/heic-decode.util',
      );
      return actual.heicToJpeg(...args);
    });
    // One being turned and MAX_HEIC_WAITING waiting.
    const queued = Array.from({ length: MAX_HEIC_WAITING + 1 }, (_, n) =>
      upload(dir, `IMG_02${n}.HEIC`, fixtureBytes, 'image/heic'),
    );
    const running = queued.map(file => jpegFromHeic(file));
    await vi.waitFor(() => expect(heicToJpeg).toHaveBeenCalledTimes(1));
    const late = upload(dir, 'IMG_0299.HEIC', fixtureBytes, 'image/heic');

    await expect(jpegFromHeic(late)).rejects.toEqual(refusedWith('FILE_HEIC_BUSY'));
    expect(fs.existsSync(late.path)).toBe(false);

    release();
    await Promise.all(running);
    expect(queued.every(file => file.mimetype === 'image/jpeg')).toBe(true);
    // Once the queue is empty, a photo is taken again.
    const again = upload(dir, 'IMG_0300.HEIC', fixtureBytes, 'image/heic');
    await jpegFromHeic(again);
    expect(again.mimetype).toBe('image/jpeg');
    vi.mocked(heicToJpeg).mockReset();
  }, 60_000);

  it('takes a JPEG labelled HEIC for the JPEG it is, also where nothing ran validateFile (Telegram)', async () => {
    const jpeg = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#f0eee8' } })
      .jpeg()
      .toBuffer();
    const file = upload(dir, 'IMG_0400.HEIC', jpeg, 'image/heic');

    await jpegFromHeic(file);

    expect(file.mimetype).toBe('image/jpeg');
    expect(path.extname(file.path)).toBe('.jpg');
    expect(fs.existsSync(file.path)).toBe(true);
    expect(heicOriginalOf(file)).toBeNull();
    expect(heicToJpeg).not.toHaveBeenCalled();
  });

  it('refuses an item listed twice in the index, whichever entry a check would read', async () => {
    // The 8192 × 8192 grid with its header at 1000 × 1000 and a second index entry
    // for the grid pointing at bytes that say 1000 × 1000.
    const bytes = fs.readFileSync(
      path.join(path.dirname(FIXTURE), 'black-grid-8192-header-1000-second-location.heic'),
    );
    const file = upload(dir, 'IMG_0401.HEIC', bytes, 'image/heic');

    await expect(jpegFromHeic(file)).rejects.toEqual(refusedWith('FILE_HEIC_UNSUPPORTED'));
    expect(heicToJpeg).not.toHaveBeenCalled();
  });

  it('refuses a malformed HEIF index fast, before decoding', async () => {
    for (const name of ['malformed-index-100.heic', 'malformed-index-same-id.heic']) {
      const bytes = fs.readFileSync(path.join(path.dirname(FIXTURE), name));
      const file = upload(dir, `${name}.HEIC`, bytes, 'image/heic');
      const started = Date.now();

      await expect(jpegFromHeic(file)).rejects.toEqual(refusedWith('FILE_HEIC_UNSUPPORTED'));

      expect(Date.now() - started).toBeLessThan(500);
      expect(heicToJpeg).not.toHaveBeenCalled();
    }
  });
});
