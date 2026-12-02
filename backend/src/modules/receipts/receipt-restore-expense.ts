import { type EntityManager, LessThanOrEqual, MoreThanOrEqual } from 'typeorm';
import type { ReceiptExpenseRefusal } from '../../contracts';
import { AuditAction, EntityType } from '../../entities/audit-event.entity';
import { TaxReturn, TaxReturnStatus } from '../../entities/tax-return.entity';
import { Transaction } from '../../entities/transaction.entity';
import type { AuditService } from '../audit/audit.service';

export interface ExpenseOutcome {
  auditEventId: string;
  transactionId: string | null;
  status: 'restored' | 'already_back' | 'not_restored';
  reason?: ReceiptExpenseRefusal;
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
 * - the row is there already (undone from the activity log meanwhile): already back.
 */
export async function restoreExpense(
  { audit, manager }: { audit: AuditService; manager: EntityManager },
  auditEventId: string,
  { workspaceId, userId }: { workspaceId: string; userId: string },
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
  const day = dayOf((event.diff as { before?: unknown } | null)?.before);
  if (day && (await inFiledPeriod(manager, workspaceId, day))) {
    return refused(auditEventId, transactionId, 'RECEIPT_EXPENSE_PERIOD_FILED');
  }
  try {
    const result = await audit.rollback(event.id, userId, workspaceId);
    return result.success
      ? { auditEventId, transactionId, status: 'restored' }
      : refused(auditEventId, transactionId, 'RECEIPT_EXPENSE_UNDO_REFUSED');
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
