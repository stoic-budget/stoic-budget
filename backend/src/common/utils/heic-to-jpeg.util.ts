import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { BadRequestException } from '@nestjs/common';
import sharp from 'sharp';
import { appError } from '../errors/app-error';
import { unlinkAll } from './file-validator.util';
import { decodeHeic } from './heic-decode.util';
import { heicKind } from './heic-file.util';

/** The largest HEIC photo read: an iPhone's 24-megapixel default fits, a 48-megapixel "HEIF Max" does not. */
export const MAX_HEIC_MEGAPIXELS = 25;

// The working copy is for reading and showing; the original keeps every pixel.
const JPEG_LONG_EDGE = 4096;
const JPEG_QUALITY = 88;

/** The file as it was sent, kept next to the JPEG made from it. */
export type HeicOriginal = Pick<
  Express.Multer.File,
  'path' | 'filename' | 'originalname' | 'mimetype' | 'size'
>;

type MaybeConverted = Express.Multer.File & { heicOriginal?: HeicOriginal };

/** The HEIC photo a JPEG was made from by `jpegFromHeic`, or null for any other file. */
export const heicOriginalOf = (file: Express.Multer.File): HeicOriginal | null =>
  (file as MaybeConverted).heicOriginal ?? null;

/** The files and the HEIC originals behind them, for removing a refused upload whole. */
export const withHeicOriginals = (files: Express.Multer.File[]): Express.Multer.File[] =>
  files.flatMap(file => {
    const original = heicOriginalOf(file);
    return original ? [file, { ...file, ...original }] : [file];
  });

/** Removes the HEIC photos behind converted files, where a record keeps one file: the JPEG. */
export const removeHeicOriginals = (files: Express.Multer.File[]): Promise<void> =>
  unlinkAll(withHeicOriginals(files).filter(file => !files.includes(file)));

async function readHeader(filePath: string): Promise<Buffer | null> {
  const handle = await fs.open(filePath, 'r').catch(() => null);
  if (!handle) return null;
  try {
    const buffer = Buffer.alloc(12);
    const { bytesRead } = await handle.read(buffer, 0, 12, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

const refuse = async (filePath: string, error: BadRequestException): Promise<never> => {
  await fs.unlink(filePath).catch(() => undefined);
  throw error;
};

/**
 * Turns an uploaded HEIC/HEIF photo (found by its bytes, whatever type or name
 * it came with) into a JPEG next to it, so everything after reads, scales and
 * shows an image it knows. The file object is changed in place to describe the
 * JPEG; the photo as sent stays on disk and in `heicOriginalOf(file)`. Any
 * other file is left as it is. A photo that cannot be decoded, or is over
 * `maxMegapixels`, is refused with a plain reason and removed.
 */
export async function jpegFromHeic(
  file: Express.Multer.File,
  maxMegapixels = MAX_HEIC_MEGAPIXELS,
): Promise<void> {
  if (heicOriginalOf(file) || !file.path) return;
  if (heicKind(file, await readHeader(file.path)) !== 'heic') return;

  const original = await fs.readFile(file.path);
  const decoded = await decodeHeic(original, maxMegapixels * 1_000_000);
  if (decoded.kind === 'too-large') {
    const megapixels = Math.round((decoded.width * decoded.height) / 100_000) / 10;
    return refuse(
      file.path,
      new BadRequestException(
        appError('FILE_HEIC_TOO_LARGE', { megapixels, limit: maxMegapixels }),
      ),
    );
  }
  if (decoded.kind !== 'image') {
    return refuse(file.path, new BadRequestException(appError('FILE_HEIC_UNSUPPORTED')));
  }

  const filename = `${randomUUID()}.jpg`;
  const jpegPath = path.join(path.dirname(file.path), filename);
  const { width, height, data } = decoded;
  const pixels = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const info = await sharp(pixels, { raw: { width, height, channels: 4 } })
    .resize({
      width: JPEG_LONG_EDGE,
      height: JPEG_LONG_EDGE,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .removeAlpha()
    .jpeg({ quality: JPEG_QUALITY })
    .toFile(jpegPath);

  const heicOriginal: HeicOriginal = {
    path: file.path,
    filename: file.filename,
    originalname: file.originalname,
    mimetype: /^image\/hei[cf]/i.test(file.mimetype) ? file.mimetype : 'image/heic',
    size: file.size,
  };
  Object.assign(file, {
    path: jpegPath,
    filename,
    originalname: `${path.parse(file.originalname || 'photo').name}.jpg`,
    mimetype: 'image/jpeg',
    size: info.size,
    heicOriginal,
  });
}
