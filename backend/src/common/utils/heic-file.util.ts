/**
 * An iPhone's HEIC/HEIF photo, by its type or, when the browser sent a vague
 * one, by its name. Nothing here can read one yet: the prebuilt sharp decodes
 * HEIF only as AVIF, and the HEVC decoder (libheif-js) is LGPL-3.0, outside the
 * licenses the project accepts.
 */
export const isHeic = (file: { mimetype: string; originalname?: string | null }): boolean =>
  /^image\/hei[cf](-sequence)?$/i.test(file.mimetype) ||
  /\.hei[cf]$/i.test(file.originalname ?? '');
