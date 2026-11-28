import type { Tag } from '../../entities/tag.entity';

/** A tag as the app reads it: no workspace or author bookkeeping. */
export type TagView = {
  id: string;
  name: string;
  color: string | null;
  description: string | null;
  tagDate: string | null;
  /** Seen by its author alone. */
  isPrivate: boolean;
};

export const tagView = (tag: Tag): TagView => ({
  id: tag.id,
  name: tag.name,
  color: tag.color ?? null,
  description: tag.description ?? null,
  tagDate: tag.tagDate ?? null,
  isPrivate: Boolean(tag.ownerMemberId),
});
