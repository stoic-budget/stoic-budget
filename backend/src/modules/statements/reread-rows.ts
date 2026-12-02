import { Logger } from '@nestjs/common';
import { In, type Repository } from 'typeorm';
import { assertRowsRemovable } from '../../common/utils/tax-lock.util';
import type { Transaction } from '../../entities/transaction.entity';
import { deleteKeepingSplits } from '../loans/loan-interest-carry';
import { transactionIdsWithAttachments } from '../transactions/helpers/repoint-split-parts';

const logger = new Logger('StatementReread');

/** The statement's message when its re-read could not be queued: reprocess it again. */
export const REREAD_NOT_QUEUED =
  'The statement could not be queued to be read again. Reprocess it once more.';

/**
 * The rows of a statement that go before it is read again. `replace` clears
 * all of them (refused while one is on a filed tax return); `merge` keeps the
 * rows a person worked on and clears the rest. Run it in the same transaction
 * as the save that queues the new reading, so a failure leaves the rows.
 */
export async function clearRowsForReread(
  transactions: Repository<Transaction>,
  statementId: string,
  workspaceId: string,
  mode: 'merge' | 'replace',
): Promise<void> {
  if (mode === 'replace') {
    await assertRowsRemovable(transactions, { statementId, workspaceId });
    await deleteKeepingSplits(transactions, workspaceId, { statementId });
    return;
  }
  // Merge mode - keep user-modified transactions, soft-delete others
  const existingTransactions = await transactions.find({ where: { statementId } });

  // A file pinned to a row is the person's work too, though it leaves updatedAt alone.
  const withFiles = await transactionIdsWithAttachments(
    transactions.manager,
    workspaceId,
    existingTransactions.map(tx => tx.id),
  );
  // Identify user-modified transactions (where updatedAt > createdAt + 1 second)
  const userModified: string[] = [];
  const toDelete: string[] = [];

  for (const tx of existingTransactions) {
    const timeDiff = tx.updatedAt.getTime() - tx.createdAt.getTime();
    // A row on a filed tax return stays whatever its timestamps say.
    if (timeDiff > 1000 || tx.taxLocked || withFiles.has(tx.id)) {
      // Modified more than 1 second after creation
      userModified.push(tx.id);
    } else {
      toDelete.push(tx.id);
    }
  }

  // Soft-delete non-modified transactions
  await deleteKeepingSplits(transactions, workspaceId, { id: In(toDelete) });

  logger.log(
    `[Reprocess Merge] Keeping ${userModified.length} user-modified transactions, deleting ${toDelete.length}`,
  );
}
