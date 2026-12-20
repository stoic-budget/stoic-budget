import type { Transaction } from '../../entities/transaction.entity';

/**
 * The category a row falls back to when nothing classifies it: one per
 * workspace and type, kept unique by UQ_categories_uncategorized. English like
 * the other default categories; it used to be the Russian 'Без категории'
 * (merged and renamed by migration 1786810000000).
 */
export const UNCATEGORIZED_CATEGORY_NAME = 'Uncategorized';

export function isUncategorizedName(name: string | null | undefined): boolean {
  return (name ?? '').trim().toLowerCase() === UNCATEGORIZED_CATEGORY_NAME.toLowerCase();
}

/**
 * SQL true while the row under `alias` still waits for a category: it has none
 * (a receipt's) or sits in the Uncategorized fallback that statement processing
 * gives every row it cannot place by payee. Pass UNCATEGORIZED_SQL_PARAMS with it.
 */
export function awaitingCategorySql(alias: string): string {
  return `(${alias}.categoryId IS NULL OR EXISTS (SELECT 1 FROM categories fallback
    WHERE fallback.id = ${alias}.categoryId AND LOWER(TRIM(fallback.name)) = :uncategorizedName))`;
}

/**
 * SQL true while the row under `alias` waits for a category, by the one rule every
 * count of such rows follows: no category or the Uncategorized fallback (a row that
 * shows a category's name, switched off or not, has one). A transfer needs none; a
 * duplicate and a pending row are not counted at all. The statements list, the
 * stage move, the documents filter, Review, the dashboard and the work strip all
 * use it, and the editor counts the same way (`waitsForCategory`); a statement's
 * Confirm all does in code (statement-rows-to-approve). Pass UNCATEGORIZED_SQL_PARAMS.
 */
export function rowAwaitingCategorySql(alias: string): string {
  return `${awaitingCategorySql(alias)} AND ${alias}.transferPairId IS NULL
    AND ${alias}.isDuplicate = false AND ${alias}.isPending = false`;
}

export const UNCATEGORIZED_SQL_PARAMS = {
  uncategorizedName: UNCATEGORIZED_CATEGORY_NAME.toLowerCase(),
};

/**
 * Rows just imported that have no category at all. Rows left in the
 * Uncategorized fallback do not count here: notifying about them would fire
 * after nearly every bank-statement import.
 */
export function countWithoutCategory(rows: Pick<Transaction, 'categoryId'>[]): number {
  return rows.filter(row => !row.categoryId).length;
}
