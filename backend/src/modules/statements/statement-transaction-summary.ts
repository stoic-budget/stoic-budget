import type { Repository } from 'typeorm';
import {
  PRIVACY_VIEWER_PARAM,
  readablePrivateSql,
} from '../../common/utils/transaction-privacy.util';
import type { Transaction } from '../../entities/transaction.entity';
import { PRIVATE_CATEGORY_NAME } from '../categories/private-category';
import {
  rowAwaitingCategorySql,
  UNCATEGORIZED_SQL_PARAMS,
} from '../categories/uncategorized-category';
import { mixedCurrenciesSql } from './helpers/mixed-totals';

/** What the documents list says about a statement's rows. */
export type StatementTransactionSummary = {
  description: string | null;
  exchangeRate: string | null;
  exchangeRateMixed: boolean;
  cardLabel: string | null;
  /** Rows still waiting for a category; transfers and duplicates need none. */
  uncategorizedCount: number;
  /** Rows in more than one currency: the statement's stored totals add them up as one. */
  mixedCurrencies: boolean;
  /** The currencies its rows are in, by code; the list says which ones a mixed statement mixes. */
  currencies: string[];
};

type StatementTransactionSummaryRow = {
  statementId: string;
  description: string | null;
  exchangeRate: string | null;
  exchangeRateCount: string;
  cardLabel: string | null;
  uncategorizedCount: string;
  mixedCurrencies: boolean;
  currencies: string[] | null;
};

export const EMPTY_TRANSACTION_SUMMARY: StatementTransactionSummary = {
  description: null,
  exchangeRate: null,
  exchangeRateMixed: false,
  cardLabel: null,
  uncategorizedCount: 0,
  mixedCurrencies: false,
  currencies: [],
};

/** A row waiting for a category, by the rule the stage move and the editor share. */
const UNCATEGORIZED_ROW = rowAwaitingCategorySql('transaction');

export async function loadTransactionSummaries(
  transactions: Repository<Transaction>,
  workspaceId: string,
  statementIds: string[],
  viewerMemberId: string | null,
): Promise<Map<string, StatementTransactionSummary>> {
  if (statementIds.length === 0) {
    return new Map();
  }

  const queryBuilder = transactions.createQueryBuilder('transaction');
  if (
    typeof queryBuilder.leftJoin !== 'function' ||
    typeof queryBuilder.addSelect !== 'function' ||
    typeof queryBuilder.getRawMany !== 'function'
  ) {
    return new Map();
  }

  const rows = await queryBuilder
    .leftJoin('transaction.wallet', 'wallet')
    .select('transaction.statementId', 'statementId')
    .addSelect(
      // The first purpose the viewer may read: another member's private row
      // does not get to describe the whole document.
      `(ARRAY_REMOVE(ARRAY_AGG(NULLIF(transaction.paymentPurpose, '') ORDER BY transaction.transactionDate ASC, transaction.createdAt ASC) FILTER (WHERE ${readablePrivateSql('transaction')}), NULL))[1]`,
      'description',
    )
    .addSelect(
      'MIN(transaction.exchangeRate) FILTER (WHERE transaction.exchangeRate IS NOT NULL)',
      'exchangeRate',
    )
    .addSelect(
      'COUNT(DISTINCT transaction.exchangeRate) FILTER (WHERE transaction.exchangeRate IS NOT NULL)',
      'exchangeRateCount',
    )
    .addSelect(
      "(ARRAY_REMOVE(ARRAY_AGG(NULLIF(wallet.name, '') ORDER BY transaction.transactionDate ASC, transaction.createdAt ASC), NULL))[1]",
      'cardLabel',
    )
    .addSelect(
      `COUNT(*) FILTER (WHERE ${UNCATEGORIZED_ROW} AND ${readablePrivateSql('transaction')})`,
      'uncategorizedCount',
    )
    .addSelect(mixedCurrenciesSql('transaction'), 'mixedCurrencies')
    .addSelect(
      "ARRAY_REMOVE(ARRAY_AGG(DISTINCT NULLIF(UPPER(transaction.currency), '')), NULL)",
      'currencies',
    )
    .where('transaction.workspaceId = :workspaceId', { workspaceId })
    .andWhere('transaction.statementId IN (:...statementIds)', { statementIds })
    .groupBy('transaction.statementId')
    .setParameter(PRIVACY_VIEWER_PARAM, viewerMemberId)
    .setParameters(UNCATEGORIZED_SQL_PARAMS)
    .getRawMany<StatementTransactionSummaryRow>();

  return new Map(
    rows.map(row => [
      row.statementId,
      {
        description: row.description ?? null,
        exchangeRate: row.exchangeRate ?? null,
        exchangeRateMixed: Number(row.exchangeRateCount || 0) > 1,
        cardLabel: row.cardLabel ?? null,
        uncategorizedCount: Number(row.uncategorizedCount || 0),
        mixedCurrencies: row.mixedCurrencies === true,
        currencies: [...(row.currencies ?? [])].sort(),
      },
    ]),
  );
}

/**
 * The category of each of these statements that holds exactly one row: that
 * row's, or null when it has none. Such a statement is one purchase, and its
 * row is what the reports, the budgets and the list's category filter count, so
 * the list shows it too, also after the row moves to another category (#1723).
 * Another member's private row reads as the workspace's `Private` category,
 * whatever it is filed under, as the rest of the list keeps it from them.
 */
export async function loadOneRowCategoryIds(
  transactions: Repository<Transaction>,
  workspaceId: string,
  statementIds: string[],
  viewerMemberId: string | null,
): Promise<Map<string, string | null>> {
  if (statementIds.length === 0) {
    return new Map();
  }
  const rows: Array<{ statementId: string; categoryId: string | null }> = await transactions.query(
    `SELECT one.statement_id AS "statementId",
            CASE WHEN one.readable THEN one.category_id ELSE (
              SELECT c.id FROM categories c
               WHERE c.workspace_id = $1 AND c.name = $4 AND c.parent_id IS NULL
                 AND c.type::text = CASE WHEN one.kind = 'income' THEN 'income' ELSE 'expense' END
            ) END AS "categoryId"
       FROM (
         SELECT t.statement_id,
                (array_agg(t.category_id))[1] AS category_id,
                (array_agg(t.transaction_type::text))[1] AS kind,
                bool_and(${readablePrivateSql('t', '$3')}) AS readable
           FROM transactions t
          WHERE t.workspace_id = $1 AND t.statement_id = ANY($2::uuid[])
          GROUP BY t.statement_id
         HAVING count(*) = 1
       ) one`,
    [workspaceId, statementIds, viewerMemberId, PRIVATE_CATEGORY_NAME],
  );
  return new Map((rows ?? []).map(row => [row.statementId, row.categoryId]));
}
