import sharp from 'sharp';

/** The tallest picture WebP can hold: a longer strip is narrowed to fit, not sent whole. */
const WEBP_MAX_SIDE = 16383;
/** A small file can unpack into a huge picture: larger ones are sent as they are, never decoded here. */
const MAX_INPUT_PIXELS = 50_000_000;

/**
 * A receipt photo scaled down to `width` pixels for a list row, turned the way
 * the camera held it. WebP keeps a PNG's transparency. A strip so long that
 * `width` would make it taller than WebP allows is narrowed instead. Null when the image
 * cannot be read here (a BMP, a HEIC, or over 50 megapixels): the caller sends the original instead.
 */
export async function scaleReceiptImage(
  image: Buffer,
  width: number,
): Promise<{ data: Buffer; mimeType: string } | null> {
  try {
    const data = await sharp(image, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .resize({ width, height: WEBP_MAX_SIDE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
    return { data, mimeType: 'image/webp' };
  } catch {
    return null;
  }
}
