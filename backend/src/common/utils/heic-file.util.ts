import { constants, copyFileSync, unlinkSync } from 'node:fs';
import * as path from 'node:path';
import { resolveUploadsDir } from './uploads.util';

/** The `ftyp` brands of a HEIC/HEIF still image or sequence: the ones the decoder accepts. */
const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1']);

/** Whether a file's first 12 bytes are a HEIC/HEIF image (`....ftyp<brand>`). */
export const isHeicSignature = (signature: Buffer | null | undefined): boolean =>
  Boolean(
    signature &&
      signature.length >= 12 &&
      signature.subarray(4, 8).toString('latin1') === 'ftyp' &&
      HEIC_BRANDS.has(signature.subarray(8, 12).toString('latin1')),
  );

/**
 * Whether the type a file was sent with says HEIC/HEIF, or, under a vague type,
 * its name does. A name alone is not enough under a type of its own: a JPEG
 * saved as "IMG_0001.HEIC" and sent as image/jpeg is the JPEG it says it is.
 */
const labelledHeic = (file: { mimetype: string; originalname?: string | null }): boolean =>
  /^image\/hei[cf](-sequence)?$/i.test(file.mimetype) ||
  (/^(application\/octet-stream)?$/i.test(file.mimetype) &&
    /\.hei[cf]$/i.test(file.originalname ?? ''));

/**
 * An iPhone's HEIC/HEIF photo: `heic` when its bytes are one, whatever type or
 * name it came with; `labelled` when only its type or name says so (the bytes
 * are something else, or could not be read); null for any other file.
 */
export const heicKind = (
  file: { mimetype: string; originalname?: string | null },
  signature: Buffer | null,
): 'heic' | 'labelled' | null => {
  if (isHeicSignature(signature)) return 'heic';
  return labelledHeic(file) ? 'labelled' : null;
};

/** The image a file's first bytes are, among those a "HEIC" from a phone or a converter turns out to be. */
const imageTypeOf = (signature: Buffer | null): { mimetype: string; extension: string } | null => {
  if (!signature) return null;
  if (signature.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) {
    return { mimetype: 'image/jpeg', extension: '.jpg' };
  }
  if (signature.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) {
    return { mimetype: 'image/png', extension: '.png' };
  }
  const riff = signature.subarray(0, 4).toString('latin1') === 'RIFF';
  return riff && signature.subarray(8, 12).toString('latin1') === 'WEBP'
    ? { mimetype: 'image/webp', extension: '.webp' }
    : null;
};

// An image extension already there is replaced, not added to: "scan.jpeg" becomes "scan.jpg".
const withExtension = (name: string, extension: string): string =>
  `${name.replace(/\.(hei[cf]|bin|jpe?g|png|webp)$/i, '')}${extension}`;

/** Moves a file to `to`, or to `to` with -2, -3… when that name is taken: never over another file. */
function moveToFreeName(from: string, to: string): string {
  const { dir, name, ext } = path.parse(to);
  for (let n = 1; n <= 100; n++) {
    const target = n === 1 ? to : path.join(dir, `${name}-${n}${ext}`);
    try {
      // Fails, rather than replaces, when the name is taken by the time it runs.
      copyFileSync(from, target, constants.COPYFILE_EXCL);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue;
      throw error;
    }
    unlinkSync(from);
    return target;
  }
  throw new Error('no free file name');
}

/**
 * `heicKind`, after taking a photo for what its bytes are: a JPEG, PNG or WebP
 * named or typed HEIC (a JPEG renamed IMG_0001.HEIC arrives as image/heic) is
 * retyped to that image and read as one, not refused as a HEIC it is not. Its
 * stored file is renamed to match, since OCR and copies go by the extension.
 * `signature` is only read, and a file only renamed, inside the uploads directory.
 */
export const heicKindByBytes = (
  file: Pick<Express.Multer.File, 'mimetype' | 'originalname' | 'path' | 'filename'>,
  signature: Buffer | null,
): 'heic' | 'labelled' | null => {
  const kind = heicKind(file, signature);
  const actual = kind === 'labelled' ? imageTypeOf(signature) : null;
  if (!actual) return kind;
  file.mimetype = actual.mimetype;
  file.originalname = withExtension(file.originalname || 'photo', actual.extension);
  // Stored as .heic, or as .bin when it came typed octet-stream or with no type.
  if (file.path && path.extname(file.path).toLowerCase() !== actual.extension) {
    const uploadsRoot = path.resolve(resolveUploadsDir());
    const stored = path.resolve(file.path);
    if (stored.startsWith(`${uploadsRoot}${path.sep}`)) {
      const renamed = moveToFreeName(stored, withExtension(stored, actual.extension));
      file.filename = path.basename(renamed);
      file.path = path.join(path.dirname(file.path), file.filename);
    }
  }
  return null;
};
