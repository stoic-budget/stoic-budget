/**
 * Keys carry the document's updatedAt, so an edited file gets a new entry; the old
 * one, and the entry of a document since deleted, are left to expire. A day keeps
 * what a deleted document leaves behind short.
 */
export const THUMBNAIL_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
