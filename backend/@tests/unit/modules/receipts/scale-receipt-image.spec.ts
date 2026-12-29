import sharp from 'sharp';
import { scaleReceiptImage } from '@/modules/receipts/helpers/scale-receipt-image';

const plain = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 240, g: 238, b: 232 } } });

describe('scaleReceiptImage', () => {
  it('turns a photo the way the camera held it and leaves no orientation tag behind', async () => {
    // Stored landscape, 400 × 200, with EXIF orientation 6: the camera was held upright.
    const photo = await plain(400, 200).jpeg().withMetadata({ orientation: 6 }).toBuffer();

    const scaled = await scaleReceiptImage(photo, 100);

    const meta = await sharp(scaled?.data).metadata();
    expect(scaled?.mimeType).toBe('image/webp');
    expect([meta.width, meta.height]).toEqual([100, 200]);
    expect(meta.orientation).toBeUndefined();
  });

  it('gives a long strip a WebP thumbnail too, narrowed to the tallest WebP can be', async () => {
    // A till roll photographed end to end: 100 × 60000, far taller than WebP's 16383.
    const strip = await plain(100, 60_000).png().toBuffer();

    const scaled = await scaleReceiptImage(strip, 400);

    expect(scaled?.mimeType).toBe('image/webp');
    const meta = await sharp(scaled?.data).metadata();
    expect(meta.height).toBe(16_383);
    expect(meta.width).toBe(Math.round((100 * 16_383) / 60_000));
  });

  it('keeps an ordinary photo at the width asked for', async () => {
    const photo = await plain(1200, 1600).jpeg().toBuffer();

    const meta = await sharp((await scaleReceiptImage(photo, 200))?.data).metadata();

    expect([meta.width, meta.height]).toEqual([200, 267]);
  });

  it('decodes no picture over 50 megapixels, however small its file: the caller sends it as it is', async () => {
    // 7100 × 7100 of one colour: a few hundred KB as PNG, 50.4 megapixels decoded.
    const bomb = await plain(7100, 7100).png({ compressionLevel: 9 }).toBuffer();

    await expect(scaleReceiptImage(bomb, 320)).resolves.toBeNull();
  }, 30_000);
});
