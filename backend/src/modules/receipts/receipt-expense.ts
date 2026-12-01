import { promises as fs } from 'node:fs';
import { In, type Repository } from 'typeorm';
import { assertRowsRemovable } from '../../common/utils/tax-lock.util';
import type { Receipt } from '../../entities/receipt.entity';
import type { Transaction } from '../../entities/transaction.entity';

/**
 * The rows deleting this receipt takes with it: the expense its approval
 * booked, with the other parts once it was split. A row it was only attached
 * to (a bank or manual row, its scan's own) stays. For a receipt approved
 * before that was kept, `withExpense` is the person's answer; without one the
 * row stays. A row on a statement always stays, whatever the marker says:
 * approval never books one there (a bank row, a scan's own). Refused (409) when a filed
 * return holds one of them, before anything is deleted (#649).
 */
export async function expenseRowsOf(
  transactions: Repository<Transaction>,
  receipt: Receipt,
  workspaceId: string,
  withExpense?: boolean,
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
  await assertRowsRemovable(transactions, { workspaceId, id: In(ids) });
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
