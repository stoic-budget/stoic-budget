import sharp from 'sharp';

/** The tallest picture WebP can hold: a longer strip is narrowed to fit, not sent whole. */
const WEBP_MAX_SIDE = 16383;
/** A small file can unpack into a huge picture: larger ones are sent as they are, never decoded here. */
const MAX_INPUT_PIXELS = 50_000_000;

// A picture just under the limit takes about 200 MB to scale; a page of receipt
// rows asks for many at once. Two at a time, the others wait their turn.
const MAX_AT_ONCE = 2;
let running = 0;
const waiting: Array<() => void> = [];

async function inTurn<T>(job: () => Promise<T>): Promise<T> {
  // A slot freed is handed straight to the next in line, so none can slip in between.
  if (running < MAX_AT_ONCE) running += 1;
  else await new Promise<void>(resolve => waiting.push(resolve));
  try {
    return await job();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  }
}

/**
 * A receipt photo scaled down to `width` pixels for a list row, turned the way
 * the camera held it. WebP keeps a PNG's transparency. A strip so long that
 * `width` would make it taller than WebP allows is narrowed instead. Null when the image
 * cannot be read here (a BMP, a HEIC, or over 50 megapixels): the caller sends the original instead.
 * At most two are scaled at once. Given a function, the image is read with it
 * only once its turn comes, so a request waiting its turn holds no file.
 */
export async function scaleReceiptImage(
  image: Buffer | (() => Promise<Buffer>),
  width: number,
): Promise<{ data: Buffer; mimeType: string } | null> {
  try {
    const data = await inTurn(async () =>
      sharp(typeof image === 'function' ? await image() : image, {
        limitInputPixels: MAX_INPUT_PIXELS,
      })
        .rotate()
        .resize({ width, height: WEBP_MAX_SIDE, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer(),
    );
    return { data, mimeType: 'image/webp' };
  } catch {
    return null;
  }
}
