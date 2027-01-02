/**
 * Keys carry the document's updatedAt, so an edited file gets a new entry; the old
 * one, and the entry of a document since deleted, are left to expire. A day keeps
 * what a deleted document leaves behind short.
 */
export const THUMBNAIL_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

/** The widths a thumbnail is made at: a few cache entries per document, whatever widths are asked for. */
export const THUMBNAIL_WIDTHS = [160, 320, 640, 1280, 1600] as const;

/** The smallest of `THUMBNAIL_WIDTHS` that covers `width`, so the picture is never blown up on screen. */
export const snapThumbnailWidth = (width: number): number =>
  THUMBNAIL_WIDTHS.find(each => each >= width) ?? THUMBNAIL_WIDTHS[THUMBNAIL_WIDTHS.length - 1];
