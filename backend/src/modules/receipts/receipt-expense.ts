import { promises as fs } from 'node:fs';
import { NotFoundException } from '@nestjs/common';
import type { EntityManager, Repository } from 'typeorm';
import { assertApiKeyScopes, type PermissionSubject } from '../../common/authz/request-permissions';
import { Permission } from '../../common/enums/permissions.enum';
import type { Receipt } from '../../entities/receipt.entity';
import type { Transaction } from '../../entities/transaction.entity';
import type { TransactionDeleteService } from '../transactions/services/transaction-delete.service';

/** How a receipt delete treats its expense (see `expenseRowsOf`). */
export interface ExpenseDeleteOptions {
  /** The person's answer for a receipt approved before approval's choice was kept. */
  withExpense?: boolean;
  /** The API key the request came with: a scoped one needs `transaction.delete`. */
  apiKey?: PermissionSubject['apiKey'];
  /** Delete for good (no trash): a receipt that was never shown, such as a scan of a filed file. */
  permanent?: boolean;
  /** Asked of the locked receipt: when it answers no, the receipt and its document stay. */
  onlyIf?: (manager: EntityManager, receipt: Receipt) => Promise<boolean>;
}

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
type ExpenseScope = { workspaceId: string; userId: string; receipts: Repository<Receipt> };

export async function expenseRowsOf(
  transactions: Repository<Transaction>,
  transactionDelete: TransactionDeleteService,
  receipt: Receipt,
  scope: ExpenseDeleteOptions & ExpenseScope,
): Promise<string[]> {
  try {
    return await bookedRows(transactions, transactionDelete, receipt, scope);
  } catch (error) {
    // A delete of the same receipt at the same moment took its rows between the
    // read and the check: the receipt is trashed now, and this one has nothing to do.
    if (
      error instanceof NotFoundException &&
      !(await scope.receipts.existsBy({ id: receipt.id, workspaceId: scope.workspaceId }))
    ) {
      return [];
    }
    throw error;
  }
}

async function bookedRows(
  transactions: Repository<Transaction>,
  transactionDelete: TransactionDeleteService,
  receipt: Receipt,
  { workspaceId, userId, withExpense, apiKey }: ExpenseDeleteOptions & ExpenseScope,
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
  // For a person both rights are one switch; a scoped key may carry only one.
  assertApiKeyScopes([Permission.TRANSACTION_DELETE], apiKey);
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
