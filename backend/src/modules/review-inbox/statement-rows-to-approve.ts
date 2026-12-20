import type { Repository } from 'typeorm';
import type { Transaction } from '../../entities/transaction.entity';
import { isUncategorizedName } from '../categories/uncategorized-category';

/**
 * A statement's rows still waiting in Review, split into those a whole-statement
 * confirm may confirm and how many stay. A row with a real category is ready, and
 * so is a transfer: it needs none (the statements list and the month close do not
 * ask for one). A row without one, or still in the Uncategorized fallback, stays,
 * since confirming it would book spending nowhere; one in a category since
 * switched off is ready, as it has one. The rule rowAwaitingCategorySql states for
 * every count. Pending rows wait for the bank.
 */
export async function statementRowsToApprove(
  transactions: Repository<Transaction>,
  workspaceId: string,
  statementId: string,
): Promise<{ ready: string[]; uncategorized: number }> {
  const rows = await transactions.find({
    where: { workspaceId, statementId, isVerified: false, isDuplicate: false, isPending: false },
    relations: { category: true },
    select: {
      id: true,
      categoryId: true,
      transferPairId: true,
      category: { id: true, name: true },
    },
  });
  const ready = rows
    .filter(
      row => row.transferPairId || (row.categoryId && !isUncategorizedName(row.category?.name)),
    )
    .map(row => row.id);
  return { ready, uncategorized: rows.length - ready.length };
}
