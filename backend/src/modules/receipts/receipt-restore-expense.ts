import { type EntityManager, LessThanOrEqual, MoreThanOrEqual } from 'typeorm';
import type { ReceiptExpenseRefusal } from '../../contracts';
import { type Day, formatDay } from '../../contracts/money/day';
import { AuditAction, AuditEvent, EntityType } from '../../entities/audit-event.entity';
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

/**
 * The days of the rows a delete took, from the snapshots its event kept: the row and its
 * mirror legs. Null when any of them has no date: the filed-period check cannot be made,
 * so the expense is not put back.
 */
function daysOf(event: { diff?: unknown; meta?: unknown }): string[] | null {
  const before = (event.diff as { before?: unknown } | null)?.before;
  const mirrors = (event.meta as { links?: { mirrors?: unknown } } | null)?.links?.mirrors;
  const days = [before, ...(Array.isArray(mirrors) ? mirrors : [])].map(row => {
    const date = (row as { transactionDate?: unknown } | null)?.transactionDate;
    const parsed = typeof date === 'string' || date instanceof Date ? new Date(date) : null;
    return parsed && !Number.isNaN(parsed.getTime()) ? formatDay(parsed) : null;
  });
  return days.every((day): day is Day => day !== null) ? days : null;
}

/**
 * Puts back the expense one audit event deleted, by undoing that event (the
 * activity log's own undo, not its admin-only route). Never throws for a refusal:
 * the receipt comes back either way, and the outcome says why the expense did not.
 * - the history entry is gone (kept a year): expired;
 * - the row, or a mirror leg that comes back with it, is dated in a period already
 *   filed: refused, or the books of that return would change without anyone filing again;
 * - the undo refuses (a category, account or statement it needs is gone, a
 *   transfer's partner): refused;
 * - the row is there already (undone from the activity log meanwhile): already back;
 * - the event was undone before and the row deleted again since, on purpose: it is
 *   not undone a second time (the undo wrote a rollback entry that names the event).
 * A restored row that another counting row repeats (the same day, amount, currency
 *   and payee) is reported, not refused.
 *
 * The filing check, the undo and its rollback entry are one transaction on one
 * connection that holds the workspace's filing lock: a filing at the same moment
 * waits (or is seen), and the undo is all or nothing, so the answer is the real state.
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
  let announce: () => Promise<void> = async () => {};
  let outcome: ExpenseOutcome;
  let rowId: string | null = null;
  try {
    outcome = await manager.transaction(async tx => {
      const event = await tx.getRepository(AuditEvent).findOne({
        where: { id: auditEventId, workspaceId },
      });
      if (!event) return refused(auditEventId, null, 'RECEIPT_EXPENSE_EXPIRED');
      const transactionId = event.entityId;
      rowId = transactionId;
      if (
        event.entityType !== EntityType.TRANSACTION ||
        event.action !== AuditAction.DELETE ||
        !event.isUndoable
      ) {
        return refused(auditEventId, transactionId, 'RECEIPT_EXPENSE_UNDO_REFUSED');
      }
      if (await tx.exists(Transaction, { where: { id: transactionId, workspaceId } })) {
        return { auditEventId, transactionId, status: 'already_back' };
      }
      if (await wasUndoneBefore(tx, workspaceId, event.id)) {
        return { auditEventId, transactionId, status: 'already_undone' };
      }
      const days = daysOf(event);
      // No date to check against the filed periods: not put back (fail closed).
      if (!days) return refused(auditEventId, transactionId, 'RECEIPT_EXPENSE_UNDO_REFUSED');
      // A filing in progress holds the workspace's filing lock until it commits: wait
      // for it, so the check below sees that return, and keep the lock until this
      // undo commits so no filing starts in between.
      await lockFilings(tx, workspaceId);
      for (const day of days) {
        if (await inFiledPeriod(tx, workspaceId, day)) {
          return refused(auditEventId, transactionId, 'RECEIPT_EXPENSE_PERIOD_FILED');
        }
      }
      const undone = await audit.rollbackDeleteWithin(tx, event.id, userId, workspaceId);
      if (!undone.result.success) {
        return refused(auditEventId, transactionId, 'RECEIPT_EXPENSE_UNDO_REFUSED');
      }
      announce = undone.announce;
      const twin = await repeatedRow(tx, workspaceId, transactionId, viewerMemberId);
      return {
        auditEventId,
        transactionId,
        status: 'restored',
        ...(twin ? { possibleDuplicateOf: twin } : {}),
      };
    });
  } catch {
    // The transaction rolled back whole: the row is not back.
    return refused(auditEventId, rowId, 'RECEIPT_EXPENSE_UNDO_REFUSED');
  }
  // The row is back and committed; a listener that fails does not change that.
  try {
    await announce();
  } catch {
    // Nothing to undo: the row stays back.
  }
  return outcome;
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
