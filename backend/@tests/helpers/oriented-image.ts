import sharp from 'sharp';

/** A one-channel picture: 0 is black, 255 white, row by row. */
export interface GreyImage {
  pixels: Buffer;
  width: number;
  height: number;
}

/** Wider than tall, white, with a black square in the top-left corner only. */
export function cornerMarkedImage(width = 48, height = 24, marker = 12): GreyImage {
  const pixels = Buffer.alloc(width * height, 255);
  for (let y = 0; y < marker; y++) pixels.fill(0, y * width, y * width + marker);
  return { pixels, width, height };
}

// 5×7 blocky letters: enough for OCR to read a word without any font installed.
const GLYPHS: Record<string, string[]> = {
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  A: ['00100', '01010', '10001', '10001', '11111', '10001', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
};

/** Black capitals on white, drawn pixel by pixel, for the letters in {@link GLYPHS}. */
export function blockText(text: string, scale = 8, pad = 40): GreyImage {
  const advance = 7 * scale;
  const width = text.length * advance + 2 * pad;
  const height = 7 * scale + 2 * pad;
  const pixels = Buffer.alloc(width * height, 255);
  [...text].forEach((char, index) => {
    GLYPHS[char].forEach((row, r) => {
      [...row].forEach((bit, c) => {
        if (bit !== '1') return;
        for (let y = 0; y < scale; y++) {
          const start = (pad + r * scale + y) * width + pad + index * advance + c * scale;
          pixels.fill(0, start, start + scale);
        }
      });
    });
  });
  return { pixels, width, height };
}

/**
 * The pixels a camera stores for `upright` together with EXIF `Orientation` = `orientation`,
 * built from the EXIF definition of where the stored row 0 and column 0 end up when shown
 * (1: top/left, 2: top/right, 3: bottom/right, 4: bottom/left, 5: left/top, 6: right/top,
 * 7: right/bottom, 8: left/bottom), so a viewer that honours the tag shows `upright`.
 */
export function storedPixels(upright: GreyImage, orientation: number): GreyImage {
  const { width: W, height: H } = upright;
  const swaps = orientation >= 5;
  const width = swaps ? H : W;
  const height = swaps ? W : H;
  const pixels = Buffer.alloc(width * height);
  for (let sy = 0; sy < height; sy++) {
    for (let sx = 0; sx < width; sx++) {
      const [dx, dy] = (
        {
          1: [sx, sy],
          2: [W - 1 - sx, sy],
          3: [W - 1 - sx, H - 1 - sy],
          4: [sx, H - 1 - sy],
          5: [sy, sx],
          6: [W - 1 - sy, sx],
          7: [W - 1 - sy, H - 1 - sx],
          8: [sy, H - 1 - sx],
        } as Record<number, [number, number]>
      )[orientation];
      pixels[sy * width + sx] = upright.pixels[dy * W + dx];
    }
  }
  return { pixels, width, height };
}

/** A JPEG as a phone saves it: the stored pixels plus the EXIF tag that turns them upright. */
export function phoneJpeg(upright: GreyImage, orientation: number): Promise<Buffer> {
  const stored = storedPixels(upright, orientation);
  return sharp(stored.pixels, { raw: { width: stored.width, height: stored.height, channels: 1 } })
    .jpeg({ quality: 95 })
    .withMetadata({ orientation })
    .toBuffer();
}

/** Mean brightness (0–255) of a square in each corner of an image. */
export async function cornerBrightness(
  image: Buffer,
  size = 8,
): Promise<{ topLeft: number; topRight: number; bottomLeft: number; bottomRight: number }> {
  const { data, info } = await sharp(image).greyscale().raw().toBuffer({ resolveWithObject: true });
  const mean = (left: number, top: number) => {
    let sum = 0;
    for (let y = top; y < top + size; y++) {
      for (let x = left; x < left + size; x++) sum += data[y * info.width + x];
    }
    return sum / (size * size);
  };
  const right = info.width - size;
  const bottom = info.height - size;
  return {
    topLeft: mean(0, 0),
    topRight: mean(right, 0),
    bottomLeft: mean(0, bottom),
    bottomRight: mean(right, bottom),
  };
}
