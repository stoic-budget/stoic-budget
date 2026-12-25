import type { Repository } from 'typeorm';
import {
  flowAmountSql,
  flowsSql,
  lastingFlowSql,
  spendingSideSql,
} from '../../common/utils/counted-transactions.util';
import { type Transaction, TransactionType } from '../../entities/transaction.entity';

export interface SpendingRow {
  date: string | Date;
  currency: string | null;
  /** The bucket's total, as it was summed: `each` times `count`. */
  amount: string;
  /** What each row of the bucket moved: spending positive, a refund negative. */
  each: string;
  /** How many rows share `each` that day, in that currency (and category). */
  count: string;
  /** Only when asked for by category. */
  categoryId?: string;
}

/**
 * Which rows a budget of their category counts, by column name, whatever the
 * day: spending or a refund (`spendingSideSql`), not a suspected duplicate, not
 * a leg of a pair (a transfer between own accounts, an adjustment, a repayment
 * of the whole expense) and income or spending at all (`flowsSql`). Every
 * budget figure and the All transactions Budget column go by it.
 */
export function countsInBudgetSql(alias: string): string {
  return `(${spendingSideSql(alias)} AND ${alias}.is_duplicate = false AND ${alias}.transfer_pair_id IS NULL AND ${flowsSql(alias)})`;
}

/**
 * The part of `countsInBudgetSql` no waiting clears (`lastingFlowSql`): a row
 * that fails it is out of budgets for good, as it stands; one that passes it
 * but not `countsInBudgetSql` will count once it is confirmed, booked or read.
 * A copy someone confirmed as one (`resolveDuplicate`: flagged and confirmed)
 * is out; a suspected copy still waits in Review.
 */
export function lastingInBudgetSql(alias: string): string {
  return `(${spendingSideSql(alias)} AND ${alias}.transfer_pair_id IS NULL AND NOT (${alias}.is_duplicate = true AND ${alias}.is_verified = true) AND ${lastingFlowSql(alias)})`;
}

/**
 * The budget's rows between two days, summed per currency and day: spending,
 * less refunds (`spendingSideSql`). A refund is income booked to an expense
 * category, say a returned purchase, or a part of an expense paid back and
 * linked to it; it takes its amount off the spending. A repayment of the whole
 * expense pairs with it, and pairs stay out, as transfers do.
 */
export function spendingRows(
  transactions: Repository<Transaction>,
  workspaceId: string,
  categoryIds: string[],
  start: Date,
  end: Date,
  byCategory = false,
): Promise<SpendingRow[]> {
  const query = transactions
    .createQueryBuilder('t')
    .select('t.transaction_date', 'date')
    .addSelect('t.currency', 'currency')
    // Rows that share an amount are one bucket: each converts and rounds on its own, then they add.
    .addSelect(
      `CASE WHEN t.transaction_type = :expense THEN ${flowAmountSql('t')} ELSE -${flowAmountSql('t')} END`,
      'each',
    )
    .addSelect('COUNT(*)', 'count')
    .where('t.workspace_id = :workspaceId', { workspaceId, expense: TransactionType.EXPENSE })
    .andWhere('t.category_id IN (:...categoryIds)', { categoryIds })
    .andWhere(countsInBudgetSql('t'))
    .andWhere('t.transaction_date >= :start', { start })
    .andWhere('t.transaction_date <= :end', { end })
    .groupBy('t.transaction_date')
    .addGroupBy('t.currency')
    .addGroupBy('3');
  if (byCategory) {
    query.addSelect('t.category_id', 'categoryId').addGroupBy('t.category_id');
  }
  return query
    .getRawMany<Omit<SpendingRow, 'amount'>>()
    .then(rows =>
      rows.map(row => ({ ...row, amount: String(Number(row.each) * Number(row.count)) })),
    );
}
