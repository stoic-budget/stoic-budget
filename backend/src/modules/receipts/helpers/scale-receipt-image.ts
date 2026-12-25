import sharp from 'sharp';

/**
 * A receipt photo scaled down to `width` pixels for a list row, turned the way
 * the camera held it. WebP keeps a PNG's transparency. Null when the image
 * cannot be read here (a BMP, a HEIC): the caller sends the original instead.
 */
export async function scaleReceiptImage(
  image: Buffer,
  width: number,
): Promise<{ data: Buffer; mimeType: string } | null> {
  try {
    const data = await sharp(image)
      .rotate()
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
    return { data, mimeType: 'image/webp' };
  } catch {
    return null;
  }
}
