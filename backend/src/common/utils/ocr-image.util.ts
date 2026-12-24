import { Logger } from '@nestjs/common';

const logger = new Logger('OcrImage');

export interface OcrImageOptions {
  /** Grey, stretch the contrast and sharpen the letters as well: what most photos need. */
  enhance: boolean;
}

/**
 * The image as OCR must read it: turned upright first. A phone stores a portrait photo
 * landscape and writes how to turn it in the EXIF `Orientation` tag (all eight values, the
 * mirrored ones too). The preview honours the tag. Tesseract honours only a big-endian tag, and
 * the old clean-up stripped the tag without turning the picture, so a photo was read sideways
 * and every field came out garbled.
 *
 * One sharp pipeline, so the picture is decoded once; the output carries no EXIF, so nothing
 * downstream turns it a second time. If sharp cannot read the file, the original goes on.
 */
export async function prepareImageForOcr(
  buffer: Buffer,
  options: OcrImageOptions,
): Promise<Buffer> {
  try {
    // sharp is a CommonJS function export: depending on the build the dynamic import hands back
    // the function itself or a namespace with it as default.
    type SharpFactory = typeof import('sharp');
    const imported = (await import('sharp')) as unknown as SharpFactory | { default: SharpFactory };
    const sharp = typeof imported === 'function' ? imported : imported.default;
    const upright = sharp(buffer).autoOrient();
    const prepared = options.enhance
      ? upright.grayscale().normalize().sharpen({ sigma: 1.5 })
      : upright;
    return await prepared.toBuffer();
  } catch (error) {
    logger.warn(`Image preparation for OCR failed; reading the original image: ${String(error)}`);
    return buffer;
  }
}
