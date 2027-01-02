import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { Receipt } from '../../entities/receipt.entity';
import { Statement } from '../../entities/statement.entity';
import { Transaction } from '../../entities/transaction.entity';
import type { TransactionDeleteService } from '../transactions/services/transaction-delete.service';
import { type ExpenseDeleteOptions, unlinkReceiptFiles } from './receipt-expense';
import { assertNotBeingRestored, isBeingRestored, trashReceipt } from './receipt-trash';
import { trashScanStatement } from './trash-scan-statement';

/**
 * Everything a receipt delete changes, in one database transaction: the scan's
 * statement, the expense rows with their audit events, and the receipt's trash
 * mark (or its row, for `permanent`). A failure in any step leaves it all as it
 * was: there is no state with the expense gone and the receipt still live (the
 * foreign key cuts its link to the row at the moment the row goes), or trashed
 * without the audit ids a restore needs. What waits for the commit (reports
 * cache, notice) and a permanent delete's files follow the commit. Answers null
 * when there was nothing to do: the receipt is trashed already (a repeated or
 * simultaneous delete answers like the first) or `onlyIf` refused, otherwise whether the scan's
 * statement went with it.
 */
export async function deleteReceiptSteps(
  manager: EntityManager,
  transactionDelete: TransactionDeleteService,
  {
    id,
    workspaceId,
    userId,
    receipt,
    expenseIds,
    permanent,
    onlyIf,
  }: {
    id: string;
    workspaceId: string;
    userId: string;
    /** Null for a receipt that is not there: nothing changes. */
    receipt: Receipt | null;
    expenseIds: readonly string[];
    permanent?: boolean;
    onlyIf?: ExpenseDeleteOptions['onlyIf'];
  },
): Promise<boolean | null> {
  if (!receipt) {
    // Not live: a receipt in the trash is a no-op to delete, unless a restore works on it.
    await assertNotBeingRestored(manager.getRepository(Receipt), { id, workspaceId });
    return false;
  }
  // Everything read through the pool is read before the transaction opens: inside it,
  // only its own connection is used, so parallel deletes cannot starve the pool.
  const prepared =
    expenseIds.length > 0 ? await transactionDelete.rowsFor(expenseIds, workspaceId, userId) : [];
  const done = await manager.transaction(async tx => {
    // The receipt's row first: a second delete of it at the same moment waits here,
    // then finds it trashed and does nothing, instead of failing on rows already gone.
    const locked = await tx.getRepository(Receipt).findOne({
      where: { id, workspaceId },
      withDeleted: true,
      lock: { mode: 'pessimistic_write' },
    });
    // A restore works on it: nothing else may delete or trash it meanwhile.
    if (locked && isBeingRestored(locked)) {
      throw new ConflictException(appError('RECEIPT_RESTORE_IN_PROGRESS'));
    }
    if (!locked || (locked.deletedAt && !permanent)) return null;
    if (onlyIf && !(await onlyIf(tx, locked))) return null;
    const statementDeleted = receipt.statementId
      ? await trashScanStatement(
          tx.getRepository(Statement),
          tx.getRepository(Transaction),
          receipt.statementId,
          workspaceId,
        )
      : false;
    const removed =
      expenseIds.length > 0
        ? await transactionDelete.removeWithEvents(
            expenseIds,
            workspaceId,
            userId,
            tx,
            prepared,
            id,
          )
        : { auditEventIds: [], afterCommit: async () => {} };
    if (permanent) await tx.getRepository(Receipt).delete({ id, workspaceId });
    else await trashReceipt(tx.getRepository(Receipt), { id, workspaceId }, removed.auditEventIds);
    return { statementDeleted, afterCommit: removed.afterCommit };
  });
  if (!done) return null;
  const { statementDeleted, afterCommit } = done;
  await afterCommit();
  // Files go only once the row has: a rolled-back delete must not lose them.
  if (permanent) await unlinkReceiptFiles(receipt.attachmentPaths);
  return statementDeleted;
}
