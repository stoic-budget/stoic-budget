import type { Repository, SelectQueryBuilder } from 'typeorm';
import { onlyCounted } from '../../../common/utils/counted-transactions.util';
import type { ReceiptDocumentsQuery } from '../../../contracts';
import type { Category, Receipt, Transaction } from '../../../entities';
import { categoryWithDescendants } from '../../categories/category-descendants';
import { applyRowMatch } from '../../statements/statement-row-match';

const NO_CATEGORY = ['uncategorized', 'none'];

/**
 * The category and merchant filters of the receipt documents. A chart's link
 * brings a merchant or a period: then the receipt's booked rows decide, by the
 * statements' rule. Without one, a category also matches the receipt's own pick.
 */
export async function filterReceiptsByRows(
  receipts: SelectQueryBuilder<Receipt>,
  filter: ReceiptDocumentsQuery,
  repositories: {
    categories: Repository<Category>;
    transactions: Repository<Transaction>;
  },
  workspaceId: string,
): Promise<void> {
  const { categoryId, merchant, transactionsFrom, transactionsTo } = filter;
  if (!(categoryId || merchant)) {
    return;
  }
  const categoryIds =
    categoryId && !NO_CATEGORY.includes(categoryId)
      ? await categoryWithDescendants(repositories.categories, workspaceId, categoryId)
      : null;

  if (merchant || transactionsFrom || transactionsTo) {
    // The booked expense with the other parts of its split, or the rows of the
    // statement a scan became, as far as charts count them: not an upload nobody
    // approved, nor the duplicate a scan leaves when attached to a bank row.
    const rows = repositories.transactions
      .createQueryBuilder('transaction')
      .select('1')
      .where('transaction.workspaceId = receipt.workspace_id')
      .andWhere(
        `(transaction.id = receipt.transaction_id
          OR transaction.statementId = receipt.statement_id
          OR transaction.splitGroupId = (SELECT part.split_group_id FROM transactions part
            WHERE part.id = receipt.transaction_id AND part.workspace_id = receipt.workspace_id))`,
      );
    onlyCounted(rows, 'transaction');
    applyRowMatch(rows, filter, categoryIds);
    receipts.andWhere(`EXISTS (${rows.getQuery()})`).setParameters(rows.getParameters());
    return;
  }

  receipts.leftJoin('receipt.transaction', 'transaction');
  if (categoryIds) {
    receipts.andWhere(
      "(transaction.category_id::text IN (:...categoryIds) OR receipt.parsed_data ->> 'categoryId' IN (:...categoryIds))",
      { categoryIds },
    );
  } else {
    receipts.andWhere(
      "COALESCE(NULLIF(receipt.parsed_data ->> 'categoryId', ''), transaction.category_id::text) IS NULL",
    );
  }
}
