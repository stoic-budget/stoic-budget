import type { ErrorCode } from '../../../common/errors/app-error';
import type { UpdateTransactionBody } from '../../../contracts';
import { AuditAction, type AuditEvent } from '../../../entities/audit-event.entity';
import type { Transaction } from '../../../entities/transaction.entity';
import {
  asSnapshot,
  changesOf,
  FIELDS,
  kindOf,
  undoableEvents,
} from '../services/transaction-history-changes';

/**
 * Descriptive columns an edit can carry besides the History's fields. None of
 * them is money or tax: putting one back changes no total.
 */
const DESCRIPTIVE = new Set<string>([
  'branchId',
  'documentNumber',
  'article',
  'activityType',
  'counterpartyBin',
  'counterpartyAccount',
  'counterpartyBank',
  'taxRelevant',
] satisfies Array<keyof UpdateTransactionBody & keyof Transaction>);

const text = (value: unknown): string | null =>
  value === null || value === undefined || value === '' ? null : String(value);

/** A later entry that changed `key`: present on both sides and different. */
function touches(event: AuditEvent, key: string): boolean {
  const diff = asSnapshot(event.diff);
  const before = asSnapshot(diff?.before);
  const after = asSnapshot(diff?.after);
  return (
    Boolean(before && after && key in before && key in after) &&
    text(before?.[key]) !== text(after?.[key])
  );
}

/**
 * A row's trail, newest first as the audit log hands it over, read once for
 * every entry asked about (#1774): where each entry sits, the newest entry that
 * changed each descriptive field, and which of the History's changes can still
 * be undone. The activity log asks this for a page of entries at a time.
 */
export interface UndoTrail {
  events: readonly AuditEvent[];
  index: ReadonlyMap<string, number>;
  newestTouch: ReadonlyMap<string, number>;
  undoable: ReadonlySet<string>;
}

export function undoTrail(
  events: readonly AuditEvent[],
  row: Transaction,
  tags: string | null,
): UndoTrail {
  const index = new Map<string, number>();
  const newestTouch = new Map<string, number>();
  events.forEach((event, at) => {
    if (!index.has(event.id)) index.set(event.id, at);
    for (const key of DESCRIPTIVE) {
      if (!newestTouch.has(key) && touches(event, key)) newestTouch.set(key, at);
    }
  });
  const items = events.map(event => ({ event, kind: kindOf(event), changes: changesOf(event) }));
  return { events, index, newestTouch, undoable: undoableEvents(items, row, tags) };
}

/**
 * The update that puts back everything one edit of a row changed, or null when
 * that cannot be done whole. By the rule of the row's History: each field the
 * edit changed must have a way back, be the latest change of that field and
 * still hold what the edit wrote. Money, tax, payee and tag changes have no
 * way back here, so an edit that touched one is refused rather than undone in
 * part. `events` come newest first, as the audit log hands them over.
 */
export function editUndoBody(
  events: AuditEvent[],
  eventId: string,
  row: Transaction,
  tags: string | null,
): UpdateTransactionBody | null {
  return undoBodyIn(undoTrail(events, row, tags), eventId, row);
}

/** `editUndoBody` over a trail read once; only the entry and those newer than it count. */
export function undoBodyIn(
  trail: UndoTrail,
  eventId: string,
  row: Transaction,
): UpdateTransactionBody | null {
  const index = trail.index.get(eventId) ?? -1;
  const target = trail.events[index];
  const diff = asSnapshot(target?.diff);
  const before = asSnapshot(diff?.before);
  const after = asSnapshot(diff?.after);
  const requested = target?.meta?.updatedFields;
  if (
    !(target && before && after && Array.isArray(requested)) ||
    target.action !== AuditAction.UPDATE ||
    kindOf(target) !== 'changed'
  ) {
    return null;
  }

  const body: Record<string, unknown> = {};
  for (const key of requested as string[]) {
    // A key the trail did not keep cannot be compared, so it cannot be put back.
    if (!(key in before && key in after)) {
      return null;
    }
    if (text(before[key]) === text(after[key]) || FIELDS.some(spec => spec.key === key)) {
      continue;
    }
    const newest = trail.newestTouch.get(key);
    if (
      !DESCRIPTIVE.has(key) ||
      (newest !== undefined && newest < index) ||
      text(row[key as keyof Transaction]) !== text(after[key])
    ) {
      return null;
    }
    body[key] = before[key] ?? null;
  }

  // The History's own fields, including ones the edit changed by side effect.
  const changes = changesOf(target);
  if (changes.length > 0 && !trail.undoable.has(eventId)) {
    return null;
  }
  for (const change of changes) {
    const spec = FIELDS.find(item => item.field === change.field);
    if (!spec?.undo) {
      return null;
    }
    body[spec.undo] = change.field === 'date' ? change.before : (before[spec.key] ?? null);
  }
  return Object.keys(body).length > 0 ? (body as UpdateTransactionBody) : null;
}

/**
 * Why the ordinary update would refuse this undo for this person, known before
 * it runs (#1774), in the rollback's own words: the person it puts back as the
 * owner has left the workspace, or it would make another member's row private.
 * The same order as the update's own checks (`assertOwnerMemberInWorkspace`,
 * then `applyPrivacy`).
 */
export function undoBodyRefusal(
  body: UpdateTransactionBody,
  row: Pick<Transaction, 'isPrivate' | 'ownerMemberId'>,
  viewerMemberId: string | null,
  isMember: (memberId: string) => boolean,
): ErrorCode | null {
  if (body.ownerMemberId && !isMember(body.ownerMemberId)) {
    return 'AUDIT_ROLLBACK_EARLIER_OWNER_LEFT';
  }
  const makesPrivate = body.isPrivate === true && row.isPrivate !== true;
  if (makesPrivate && !(row.ownerMemberId && row.ownerMemberId === viewerMemberId)) {
    return 'AUDIT_ROLLBACK_PRIVATE_NOT_YOURS';
  }
  return null;
}
