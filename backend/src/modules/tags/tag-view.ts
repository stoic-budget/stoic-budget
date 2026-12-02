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
  /** `habit`: marks purchases of one of the author's habits. */
  kind: 'tag' | 'habit';
  /** A Lucide icon, `lucide:<name>`; a habit's. */
  icon: string | null;
};

export const tagView = (tag: Tag): TagView => ({
  id: tag.id,
  name: tag.name,
  color: tag.color ?? null,
  description: tag.description ?? null,
  tagDate: tag.tagDate ?? null,
  isPrivate: Boolean(tag.ownerMemberId),
  kind: tag.kind ?? 'tag',
  icon: tag.icon ?? null,
});
