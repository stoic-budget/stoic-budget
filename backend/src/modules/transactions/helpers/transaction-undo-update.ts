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
  const index = events.findIndex(event => event.id === eventId);
  const target = events[index];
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
    const later = events.slice(0, index);
    if (
      !DESCRIPTIVE.has(key) ||
      later.some(event => touches(event, key)) ||
      text(row[key as keyof Transaction]) !== text(after[key])
    ) {
      return null;
    }
    body[key] = before[key] ?? null;
  }

  // The History's own fields, including ones the edit changed by side effect.
  const changes = changesOf(target);
  if (changes.length > 0) {
    const items = events.map(event => ({
      event,
      kind: kindOf(event),
      changes: changesOf(event),
    }));
    if (!undoableEvents(items, row, tags).has(eventId)) {
      return null;
    }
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
