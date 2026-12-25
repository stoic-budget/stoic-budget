import type { Repository } from 'typeorm';
import { canReadPrivate } from '../../common/utils/transaction-privacy.util';
import { StatementStatus } from '../../entities/statement.entity';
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
 *
 * A statement held for a check (`needs_review`: balance off or possibly misread)
 * confirms nothing: its page promises the rows stay out of every figure until
 * someone confirms the discrepancy there, and they stay out only while
 * unconfirmed (`onlyCounted`; no other path confirms them either, see
 * `held-statement.ts`). All its waiting rows are reported as `held`, and none
 * as `uncategorized`, so the answer names the one thing to do first; another
 * member's private row is left out of `held`, as Review's own approval does
 * (`heldRows`): it is theirs to confirm.
 */
export async function statementRowsToApprove(
  transactions: Repository<Transaction>,
  { workspaceId, viewerMemberId }: { workspaceId: string; viewerMemberId: string | null },
  statement: { id: string; status: StatementStatus },
): Promise<{ ready: string[]; uncategorized: number; held: number }> {
  const statementId = statement.id;
  const rows = await transactions.find({
    where: { workspaceId, statementId, isVerified: false, isDuplicate: false, isPending: false },
    relations: { category: true },
    select: {
      id: true,
      categoryId: true,
      transferPairId: true,
      isPrivate: true,
      ownerMemberId: true,
      category: { id: true, name: true },
    },
  });
  const ready = rows
    .filter(
      row => row.transferPairId || (row.categoryId && !isUncategorizedName(row.category?.name)),
    )
    .map(row => row.id);
  if (statement.status === StatementStatus.NEEDS_REVIEW) {
    const held = rows.filter(row => canReadPrivate(row, viewerMemberId)).length;
    return { ready: [], uncategorized: 0, held };
  }
  return { ready, uncategorized: rows.length - ready.length, held: 0 };
}
