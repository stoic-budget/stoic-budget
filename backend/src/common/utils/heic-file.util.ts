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
