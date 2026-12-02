import type { Tag } from '../../entities/tag.entity';
import { PRIVACY_VIEWER_PARAM } from './transaction-privacy.util';

/**
 * A private tag (`owner_member_id` set) is seen by its owner alone: not the
 * workspace owner, not an admin. A `null` viewer (a scheduled report, a
 * shared table, an export) sees shared tags only.
 */
export function canSeeTag(tag: Pick<Tag, 'ownerMemberId'>, viewerMemberId: string | null): boolean {
  // A tag read without the column (a narrow select) counts as shared.
  return !tag.ownerMemberId || tag.ownerMemberId === viewerMemberId;
}

/** The tags of a list the viewer may see; a missing list is empty. */
export function visibleTags<T extends Pick<Tag, 'ownerMemberId'>>(
  tags: readonly T[] | null | undefined,
  viewerMemberId: string | null,
): T[] {
  return (tags ?? []).filter(tag => canSeeTag(tag, viewerMemberId));
}

/**
 * The set to store when a viewer replaces a record's tags: what they chose,
 * plus the tags already there that they cannot see. Without the second part,
 * one member saving a receipt would silently strip another member's private
 * tag from it.
 */
export function withHiddenTags<T extends Pick<Tag, 'id' | 'ownerMemberId'>>(
  chosen: readonly T[],
  current: readonly T[] | null | undefined,
  viewerMemberId: string | null,
): T[] {
  const kept = (current ?? []).filter(
    tag => !(canSeeTag(tag, viewerMemberId) || chosen.some(pick => pick.id === tag.id)),
  );
  return [...chosen, ...kept];
}

/**
 * `canSeeTag` as SQL over the `tags` row aliased `alias`. `param` spells the
 * viewer's member id (`:privacyViewerId` by default). Bound to NULL it keeps
 * shared tags only: `owner_member_id = NULL` is never true.
 */
export function visibleTagSql(alias: string, param = `:${PRIVACY_VIEWER_PARAM}`): string {
  return `(${alias}.owner_member_id IS NULL OR ${alias}.owner_member_id = ${param})`;
}

const MAX_DEPTH = 4;

const isPrivateTagView = (value: unknown): boolean =>
  Boolean(value) &&
  typeof value === 'object' &&
  (value as Record<string, unknown>).isPrivate === true &&
  'name' in (value as Record<string, unknown>);

/**
 * An answer the audit trail keeps no entry of: a private tag's own create or
 * edit, or a record's tag set that holds private tags only (an entry with an
 * empty set would still hint that something hidden is there).
 */
export function isPrivateTagAnswer(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.length > 0 && value.every(isPrivateTagView);
  }
  return isPrivateTagView(value);
}

/**
 * An answer as the audit trail may keep it: private tags in it (views with
 * `isPrivate: true`) are left out, id and all. The trail is read by the
 * workspace's admins, who must not learn what a member keeps to themselves,
 * nor which rows carry it.
 */
export function withoutPrivateTagNames(value: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH || value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .filter(item => !isPrivateTagView(item))
      .map(item => withoutPrivateTagNames(item, depth + 1));
  }
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => !isPrivateTagView(item))
      .map(([key, item]) => [key, withoutPrivateTagNames(item, depth + 1)]),
  );
}
