import type { SelectQueryBuilder } from 'typeorm';
import type { StatementsQuery } from '../../contracts';
import type { Transaction } from '../../entities/transaction.entity';
import {
  rowAwaitingCategorySql,
  UNCATEGORIZED_SQL_PARAMS,
} from '../categories/uncategorized-category';

export type RowMatchFilters = Pick<
  StatementsQuery,
  'categoryId' | 'merchant' | 'transactionsFrom' | 'transactionsTo'
>;

/**
 * Narrows a query on `transaction` to the rows a category or merchant link stands
 * for, so statements and receipts are picked by the same rows. `categoryIds` is
 * the chosen category with every category below it.
 */
export function applyRowMatch(
  rows: SelectQueryBuilder<Transaction>,
  filters: RowMatchFilters,
  categoryIds: string[] | null,
): void {
  if (filters.categoryId === 'uncategorized') {
    // The rows the list counts as waiting for a category, by the same rule.
    rows.andWhere(rowAwaitingCategorySql('transaction'), UNCATEGORIZED_SQL_PARAMS);
  } else if (filters.categoryId === 'none') {
    // A chart's "no category" band: the rows it adds up, with no category at all.
    rows.andWhere('transaction.categoryId IS NULL');
  } else if (categoryIds) {
    // A parent's figure in the reports includes its subcategories; so does its list.
    rows.andWhere('transaction.categoryId IN (:...categoryIds)', { categoryIds });
  }
  if (filters.merchant) {
    // The merchant key the analytics charts group by.
    rows.andWhere(
      'LOWER(TRIM(COALESCE(transaction.vendorNormalized, transaction.counterpartyName))) = :merchant',
      { merchant: filters.merchant.trim().toLowerCase() },
    );
  }
  if (filters.transactionsFrom) {
    rows.andWhere('transaction.transactionDate >= :transactionsFrom', {
      transactionsFrom: filters.transactionsFrom,
    });
  }
  if (filters.transactionsTo) {
    rows.andWhere('transaction.transactionDate <= :transactionsTo', {
      transactionsTo: filters.transactionsTo,
    });
  }
}
