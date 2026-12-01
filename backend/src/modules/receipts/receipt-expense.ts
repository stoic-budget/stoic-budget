import { promises as fs } from 'node:fs';
import type { Repository } from 'typeorm';
import type { Receipt } from '../../entities/receipt.entity';
import type { Transaction } from '../../entities/transaction.entity';
import type { TransactionDeleteService } from '../transactions/services/transaction-delete.service';

/**
 * The rows deleting this receipt takes with it: the expense its approval
 * booked, with the other parts once it was split. A row it was only attached
 * to (a bank or manual row, its scan's own) stays. For a receipt approved
 * before that was kept, `withExpense` is the person's answer; without one the
 * row stays. A row on a statement always stays, whatever the marker says:
 * approval never books one there (a bank row, a scan's own). Whatever would
 * refuse their delete (a filed return: 409, a split loan payment) refuses
 * here, before the receipt's own steps touch anything (#649).
 */
export async function expenseRowsOf(
  transactions: Repository<Transaction>,
  transactionDelete: TransactionDeleteService,
  receipt: Receipt,
  {
    workspaceId,
    userId,
    withExpense,
  }: { workspaceId: string; userId: string; withExpense?: boolean },
): Promise<string[]> {
  const known = receipt.createdTransaction;
  if (!receipt.transactionId || known === false || (known == null && withExpense !== true)) {
    return [];
  }
  const row = await transactions.findOne({
    where: { id: receipt.transactionId, workspaceId },
    select: { id: true, statementId: true, splitGroupId: true },
  });
  if (!row || row.statementId) {
    return [];
  }
  const ids = row.splitGroupId
    ? (
        await transactions.find({
          where: { workspaceId, splitGroupId: row.splitGroupId },
          select: { id: true },
        })
      ).map(part => part.id)
    : [row.id];
  await transactionDelete.assertRemovable(ids, workspaceId, userId);
  return ids;
}

/** Best-effort: a missing or already-removed file does not block the delete. */
export async function unlinkReceiptFiles(paths: readonly string[] | null | undefined) {
  for (const attachmentPath of paths ?? []) {
    try {
      await fs.unlink(attachmentPath);
    } catch {
      // Already gone.
    }
  }
}
