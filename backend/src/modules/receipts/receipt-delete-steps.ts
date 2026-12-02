import type { EntityManager } from 'typeorm';
import { Receipt } from '../../entities/receipt.entity';
import { Statement } from '../../entities/statement.entity';
import { Transaction } from '../../entities/transaction.entity';
import type { TransactionDeleteService } from '../transactions/services/transaction-delete.service';
import { unlinkReceiptFiles } from './receipt-expense';
import { trashReceipt } from './receipt-trash';
import { trashScanStatement } from './trash-scan-statement';

/**
 * Everything a receipt delete changes, in one database transaction: the scan's
 * statement, the expense rows with their audit events, and the receipt's trash
 * mark (or its row, for `permanent`). A failure in any step leaves it all as it
 * was: there is no state with the expense gone and the receipt still live (the
 * foreign key cuts its link to the row at the moment the row goes), or trashed
 * without the audit ids a restore needs. What waits for the commit (reports
 * cache, notice) and a permanent delete's files follow the commit.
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
  }: {
    id: string;
    workspaceId: string;
    userId: string;
    /** Null for a receipt that is not there (a repeated delete): nothing changes. */
    receipt: Receipt | null;
    expenseIds: readonly string[];
    permanent?: boolean;
  },
): Promise<boolean> {
  if (!receipt) return false;
  const { statementDeleted, afterCommit } = await manager.transaction(async tx => {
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
        ? await transactionDelete.removeWithEvents(expenseIds, workspaceId, userId, tx)
        : { auditEventIds: [], afterCommit: async () => {} };
    if (permanent) await tx.getRepository(Receipt).delete({ id, workspaceId });
    else await trashReceipt(tx.getRepository(Receipt), { id, workspaceId }, removed.auditEventIds);
    return { statementDeleted, afterCommit: removed.afterCommit };
  });
  await afterCommit();
  // Files go only once the row has: a rolled-back delete must not lose them.
  if (permanent) await unlinkReceiptFiles(receipt.attachmentPaths);
  return statementDeleted;
}
