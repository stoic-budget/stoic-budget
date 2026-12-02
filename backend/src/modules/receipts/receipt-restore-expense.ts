import { type EntityManager, LessThanOrEqual, MoreThanOrEqual } from 'typeorm';
import type { ReceiptExpenseRefusal } from '../../contracts';
import { AuditAction, EntityType } from '../../entities/audit-event.entity';
import { TaxReturn, TaxReturnStatus } from '../../entities/tax-return.entity';
import { Transaction } from '../../entities/transaction.entity';
import type { AuditService } from '../audit/audit.service';
import { lockFilings } from '../tax/filed-periods';

export interface ExpenseOutcome {
  auditEventId: string;
  transactionId: string | null;
  status: 'restored' | 'already_back' | 'already_undone' | 'not_restored';
  reason?: ReceiptExpenseRefusal;
  possibleDuplicateOf?: string;
}

const refused = (
  auditEventId: string,
  transactionId: string | null,
  reason: ReceiptExpenseRefusal,
): ExpenseOutcome => ({ auditEventId, transactionId, status: 'not_restored', reason });

/** The day a deleted row was dated, from the snapshot its delete event kept. */
function dayOf(before: unknown): string | null {
  const date = (before as { transactionDate?: unknown } | null)?.transactionDate;
  return typeof date === 'string' || date instanceof Date
    ? new Date(date).toISOString().slice(0, 10)
    : null;
}

/**
 * Puts back the expense one audit event deleted, by undoing that event (the
 * activity log's own undo, not its admin-only route). Never throws for a refusal:
 * the receipt comes back either way, and the outcome says why the expense did not.
 * - the history entry is gone (kept a year): expired;
 * - the row is dated in a period already filed: refused, or the books of that
 *   return would change without anyone filing again;
 * - the undo refuses (a category, account or statement it needs is gone, a
 *   transfer's partner): refused;
 * - the row is there already (undone from the activity log meanwhile): already back;
 * - the event was undone before and the row deleted again since, on purpose: it is
 *   not undone a second time (the undo wrote a rollback entry that names the event).
 * A restored row that another counting row repeats (the same day, amount, currency
 *   and payee) is reported, not refused.
 */
export async function restoreExpense(
  { audit, manager }: { audit: AuditService; manager: EntityManager },
  auditEventId: string,
  {
    workspaceId,
    userId,
    viewerMemberId = null,
  }: { workspaceId: string; userId: string; viewerMemberId?: string | null },
): Promise<ExpenseOutcome> {
  const event = await audit.findEventById(auditEventId, workspaceId);
  if (!event) return refused(auditEventId, null, 'RECEIPT_EXPENSE_EXPIRED');
  const transactionId = event.entityId;
  if (
    event.entityType !== EntityType.TRANSACTION ||
    event.action !== AuditAction.DELETE ||
    !event.isUndoable
  ) {
    return refused(auditEventId, transactionId, 'RECEIPT_EXPENSE_UNDO_REFUSED');
  }
  if (await manager.exists(Transaction, { where: { id: transactionId, workspaceId } })) {
    return { auditEventId, transactionId, status: 'already_back' };
  }
  if (await wasUndoneBefore(manager, workspaceId, event.id)) {
    return { auditEventId, transactionId, status: 'already_undone' };
  }
  const day = dayOf((event.diff as { before?: unknown } | null)?.before);
  if (day) {
    // A filing in progress holds the workspace's filing lock until it commits: wait for
    // it, so the check below sees that return. The lock is kept (the restore's own
    // transaction) until the receipt is back, so no filing can start in between.
    await lockFilings(manager, workspaceId);
  }
  if (day && (await inFiledPeriod(manager, workspaceId, day))) {
    return refused(auditEventId, transactionId, 'RECEIPT_EXPENSE_PERIOD_FILED');
  }
  try {
    const result = await audit.rollback(event.id, userId, workspaceId);
    if (!result.success)
      return refused(auditEventId, transactionId, 'RECEIPT_EXPENSE_UNDO_REFUSED');
    const twin = await repeatedRow(manager, workspaceId, transactionId, viewerMemberId);
    return {
      auditEventId,
      transactionId,
      status: 'restored',
      ...(twin ? { possibleDuplicateOf: twin } : {}),
    };
  } catch {
    return refused(auditEventId, transactionId, 'RECEIPT_EXPENSE_UNDO_REFUSED');
  }
}

async function inFiledPeriod(
  manager: EntityManager,
  workspaceId: string,
  day: string,
): Promise<boolean> {
  return manager.exists(TaxReturn, {
    where: {
      workspaceId,
      status: TaxReturnStatus.FILED,
      periodStart: LessThanOrEqual(day),
      periodEnd: MoreThanOrEqual(day),
    },
  });
}

/** An undo of this event is in the trail already: `AuditService.rollback` writes `meta.rollbackOf`. */
async function wasUndoneBefore(
  manager: EntityManager,
  workspaceId: string,
  eventId: string,
): Promise<boolean> {
  const rows = (await manager.query(
    `SELECT 1 FROM audit_events
      WHERE workspace_id = $1 AND action = 'rollback' AND meta ->> 'rollbackOf' = $2 LIMIT 1`,
    [workspaceId, eventId],
  )) as unknown[];
  return rows.length > 0;
}

/**
 * Another row that counts and says the same: the restored row's day, amounts,
 * currency and payee. (The import matchers compare a statement row with a hand-booked
 * one, with their own tolerances; this asks only whether the same thing was typed twice.)
 * It looks only at rows the restorer can read (`canReadPrivate`).
 */
async function repeatedRow(
  manager: EntityManager,
  workspaceId: string,
  restoredId: string,
  viewerMemberId: string | null,
): Promise<string | null> {
  const restored = await manager.findOne(Transaction, { where: { id: restoredId, workspaceId } });
  if (!restored) return null;
  const query = manager
    .getRepository(Transaction)
    .createQueryBuilder('t')
    .select('t.id')
    .where('t.workspaceId = :workspaceId', { workspaceId })
    .andWhere('t.id != :restoredId', { restoredId })
    .andWhere('t.isVerified = true AND t.isDuplicate = false')
    // Only rows the restorer may read: a private row of another member is not even confirmed to exist.
    .andWhere('(t.isPrivate = false OR t.ownerMemberId = :viewerMemberId)', { viewerMemberId })
    .andWhere('t.transactionDate = :day', { day: restored.transactionDate })
    .andWhere('t.currency = :currency', { currency: restored.currency })
    .andWhere('COALESCE(t.debit, 0) = :debit AND COALESCE(t.credit, 0) = :credit', {
      debit: restored.debit ?? 0,
      credit: restored.credit ?? 0,
    });
  if (restored.counterpartyName) {
    query.andWhere('LOWER(t.counterpartyName) = LOWER(:payee)', {
      payee: restored.counterpartyName,
    });
  }
  return (await query.orderBy('t.id').getOne())?.id ?? null;
}
