import { comparedDecimals } from '../../../common/utils/money.util';
import type {
  TransactionHistory,
  TransactionHistoryField,
  UpdateTransactionBody,
} from '../../../contracts';
import { AuditAction, type AuditEvent } from '../../../entities/audit-event.entity';
import type { Transaction } from '../../../entities/transaction.entity';
import { tagSetKey, touchesTags } from '../helpers/tag-set-restore';

type Kind = TransactionHistory['entries'][number]['kind'];

type Snapshot = Record<string, unknown>;

/**
 * The fields a person cares about, keyed by where the audit snapshot keeps
 * them. Everything else in a snapshot (ledger stamps, tax figures, updatedAt)
 * is bookkeeping and never shown. `undo` names the update field that puts the
 * old value back; a field without one cannot be undone from the history.
 */
export const FIELDS: ReadonlyArray<{
  field: TransactionHistoryField;
  key: keyof Transaction & string;
  undo?: keyof UpdateTransactionBody;
}> = [
  { field: 'category', key: 'categoryId', undo: 'categoryId' },
  { field: 'payee', key: 'payeeId' },
  { field: 'amount', key: 'amount' },
  { field: 'currency', key: 'currency' },
  { field: 'type', key: 'transactionType' },
  { field: 'date', key: 'transactionDate', undo: 'transactionDate' },
  { field: 'name', key: 'counterpartyName', undo: 'counterpartyName' },
  { field: 'purpose', key: 'paymentPurpose', undo: 'paymentPurpose' },
  { field: 'account', key: 'walletId', undo: 'walletId' },
  { field: 'owner', key: 'ownerMemberId', undo: 'ownerMemberId' },
  { field: 'private', key: 'isPrivate', undo: 'isPrivate' },
  { field: 'confirmed', key: 'isVerified', undo: 'isVerified' },
  { field: 'budgets', key: 'excludedFromBudgets', undo: 'excludedFromBudgets' },
  { field: 'flows', key: 'countsAsFlow', undo: 'countsAsFlow' },
  { field: 'comment', key: 'comments', undo: 'comments' },
];

/**
 * One value as the history compares and shows it: "289.00" and 289 are the
 * same amount; a KWD amount keeps its fils ("12.345", #1139).
 */
export function normalize(
  field: TransactionHistoryField,
  value: unknown,
  currency?: unknown,
): string | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  if (field === 'amount') {
    const amount = Number(value);
    return Number.isFinite(amount)
      ? amount.toFixed(comparedDecimals(String(currency ?? '')))
      : null;
  }
  if (field === 'date') {
    const text = value instanceof Date ? value.toISOString() : String(value);
    return text.slice(0, 10);
  }
  return String(value).trim() || null;
}

export const asSnapshot = (value: unknown): Snapshot | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Snapshot) : null;

export interface RawChange {
  field: TransactionHistoryField;
  before: string | null;
  after: string | null;
}

/** The fields an event really changed: present on both sides and different. */
export function changesOf(event: AuditEvent): RawChange[] {
  const diff = asSnapshot(event.diff);
  const before = asSnapshot(diff?.before);
  const after = asSnapshot(diff?.after);
  if (!(before && after)) {
    return [];
  }
  const changes: RawChange[] = [];
  for (const { field, key } of FIELDS) {
    if (!(key in before && key in after)) {
      continue;
    }
    const was = normalize(field, before[key], before.currency);
    const now = normalize(field, after[key], after.currency);
    // An amount never becomes empty; a null there is a redacted snapshot.
    if (was === now || (field === 'amount' && (was === null || now === null))) {
      continue;
    }
    changes.push({ field, before: was, after: now });
  }
  // A relation, not a column: written as `tagIds` by the bulk add and its undo.
  if (Array.isArray(before.tagIds) && Array.isArray(after.tagIds)) {
    const was = tagSetKey(before.tagIds as string[]);
    const now = tagSetKey(after.tagIds as string[]);
    if (was !== now) {
      changes.push({ field: 'tags', before: was, after: now });
    }
  }
  return changes;
}

/** What an audit entry of the row was, as the history names it; null for one it does not show. */
export function kindOf(event: AuditEvent): Kind | null {
  const path = typeof event.meta?.path === 'string' ? event.meta.path : '';
  switch (event.action) {
    case AuditAction.CREATE:
      return path.includes('/attachments') ? 'attachment' : 'created';
    case AuditAction.APPLY_RULE:
      return 'rule';
    case AuditAction.UPDATE:
      if (event.meta?.operation === 'split') return 'split';
      if (event.meta?.operation === 'unsplit') return 'unsplit';
      return 'changed';
    case AuditAction.ROLLBACK:
      // An undo written as an edit shows as that edit, not twice.
      return event.meta?.recordedAsEdit ? null : 'changed';
    default:
      return null;
  }
}

/**
 * The changes that can be put back: for each field only its latest change,
 * and only while the row still holds what that change wrote. Undoing it is a
 * change of its own, so the one before becomes reachable again through it.
 * On a statement held for a check (`held`) a change that unconfirmed the row
 * cannot be put back: that would confirm it before the check (#1770).
 */
export function undoableEvents(
  items: Array<{ event: AuditEvent; kind: Kind | null; changes: RawChange[] }>,
  transaction: Transaction,
  tags: string | null,
  held = false,
): Set<string> {
  const ids = new Set<string>();
  const touched = new Set<TransactionHistoryField>();
  // Newest first, as the audit log hands them over.
  for (const { event, kind, changes } of items) {
    // A hand edit of the tags (PUT /:id/tags) shows no change but makes older tag changes final.
    if (changes.length === 0 && touchesTags(event)) {
      touched.add('tags');
    }
    if (kind !== 'changed' || changes.length === 0) {
      continue;
    }
    const latest = changes.every(change => !touched.has(change.field));
    const confirms = changes.some(
      change => change.field === 'confirmed' && change.before === 'true',
    );
    if (latest && !(held && confirms) && canUndo(changes, transaction, tags)) {
      ids.add(event.id);
    }
    for (const change of changes) {
      touched.add(change.field);
    }
  }
  return ids;
}

/** Every field has a way back and still holds what the change wrote. */
function canUndo(changes: RawChange[], transaction: Transaction, tags: string | null): boolean {
  return changes.every(change => {
    if (change.field === 'tags') {
      return tags === change.after;
    }
    const spec = FIELDS.find(item => item.field === change.field);
    const back = spec?.undo !== undefined || (change.field === 'payee' && change.before !== null);
    return (
      back &&
      spec !== undefined &&
      normalize(change.field, transaction[spec.key], transaction.currency) === change.after
    );
  });
}
