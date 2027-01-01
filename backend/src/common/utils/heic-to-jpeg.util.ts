import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { BadRequestException, HttpException, ServiceUnavailableException } from '@nestjs/common';
import { appError } from '../errors/app-error';
import { unlinkAll } from './file-validator.util';
import { heicCanvas } from './heic-canvas.util';
import { heicToJpeg } from './heic-decode.util';
import { heicKindByBytes } from './heic-file.util';
import { onePhotoAtATime } from './one-photo-at-a-time.util';
import { resolveUploadsDir } from './uploads.util';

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

/**
 * Checks and converts every file of one request with `prepare`. When one is
 * refused, the whole request goes: every file sent, the JPEGs made from HEIC
 * photos and the photos behind them, so a refused upload leaves nothing on disk.
 */
export async function prepareAllOrNone(
  files: Express.Multer.File[],
  prepare: (file: Express.Multer.File) => Promise<void> | void,
): Promise<void> {
  try {
    for (const file of files) await prepare(file);
  } catch (error) {
    await unlinkAll(withHeicOriginals(files));
    throw error;
  }
}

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

const refuse = async (filePath: string, error: HttpException): Promise<never> => {
  await fs.unlink(filePath).catch(() => undefined);
  throw error;
};

/**
 * Turns an uploaded HEIC/HEIF photo (found by its bytes, whatever type or name
 * it came with) into a JPEG next to it, so everything after reads, scales and
 * shows an image it knows. The file object is changed in place to describe the
 * JPEG; the photo as sent stays on disk and in `heicOriginalOf(file)`. Any
 * other file is left as it is. A photo that cannot be decoded, or is over
 * `maxMegapixels`, is refused with a plain reason and removed; so is one the
 * server failed to convert, with a reason that says the server failed. Only a
 * file inside the uploads directory is touched.
 */
export async function jpegFromHeic(
  file: Express.Multer.File,
  maxMegapixels = MAX_HEIC_MEGAPIXELS,
): Promise<void> {
  if (heicOriginalOf(file) || !file.path) return;
  const uploadsRoot = path.resolve(resolveUploadsDir());
  const source = path.resolve(file.path);
  if (!source.startsWith(`${uploadsRoot}${path.sep}`)) return;
  // Read by its bytes here too, for routes that do not run validateFile (Telegram):
  // a JPEG, PNG or WebP labelled HEIC is retyped and renamed, not left as image/heic.
  if (heicKindByBytes(file, await readHeader(source)) !== 'heic') return;
  // A HEIC is never renamed above, so `source` is still where it is.
  await oneHeicAtATime(source, () => convert(file, source, maxMegapixels));
}

/**
 * One photo at a time, from reading the file to the last byte of the JPEG, and at
 * most `MAX_HEIC_WAITING` more waiting. Each photo is turned in a process of its
 * own that hands its memory back when it ends, so a queue adds no memory. Receipts
 * being read stand in the same queue, so a wait is a minute or two at worst as a
 * rule (about 10 s a photo); past the cap the answer is "busy, try again in a
 * minute". Ten photos sent at once all get through.
 */
export const MAX_HEIC_WAITING = 9;
let heicJobs = 0;
async function oneHeicAtATime<T>(source: string, job: () => Promise<T>): Promise<T> {
  if (heicJobs > MAX_HEIC_WAITING) {
    return refuse(source, new ServiceUnavailableException(appError('FILE_HEIC_BUSY')));
  }
  heicJobs += 1;
  try {
    return await onePhotoAtATime(job);
  } finally {
    heicJobs -= 1;
  }
}

async function convert(
  file: Express.Multer.File,
  source: string,
  maxMegapixels: number,
): Promise<void> {
  // Sized from the file's own boxes before the decoder sees it: a header can lie.
  const canvas = heicCanvas(await fs.readFile(source));
  if (canvas.kind !== 'size') {
    return refuse(source, new BadRequestException(appError('FILE_HEIC_UNSUPPORTED')));
  }
  const tooLarge = (width: number, height: number) => {
    const megapixels = Math.round((width * height) / 100_000) / 10;
    return refuse(
      source,
      new BadRequestException(
        appError('FILE_HEIC_TOO_LARGE', { megapixels, limit: maxMegapixels }),
      ),
    );
  };
  const maxPixels = maxMegapixels * 1_000_000;
  if (canvas.width * canvas.height > maxPixels) return tooLarge(canvas.width, canvas.height);

  const filename = `${randomUUID()}.jpg`;
  const jpegPath = path.join(path.dirname(source), filename);
  const converted = await heicToJpeg({
    source,
    target: jpegPath,
    maxPixels,
    longEdge: JPEG_LONG_EDGE,
    quality: JPEG_QUALITY,
  });
  if (converted.kind === 'too-large') return tooLarge(converted.width, converted.height);
  if (converted.kind !== 'jpeg') {
    // A JPEG cut off midway by a timeout or a crash.
    await fs.unlink(jpegPath).catch(() => undefined);
    const refusal = {
      failed: () => new ServiceUnavailableException(appError('FILE_HEIC_CONVERT_FAILED')),
      'over-memory': () => new BadRequestException(appError('FILE_HEIC_OVER_MEMORY')),
      unreadable: () => new BadRequestException(appError('FILE_HEIC_UNSUPPORTED')),
    }[converted.kind];
    return refuse(source, refusal());
  }

  const heicOriginal: HeicOriginal = {
    path: file.path,
    filename: file.filename,
    originalname: file.originalname,
    mimetype: /^image\/hei[cf]/i.test(file.mimetype) ? file.mimetype : 'image/heic',
    size: file.size,
  };
  Object.assign(file, {
    path: path.join(path.dirname(file.path), filename),
    filename,
    originalname: `${path.parse(file.originalname || 'photo').name}.jpg`,
    mimetype: 'image/jpeg',
    size: converted.size,
    heicOriginal,
  });
}
