import type { Transaction } from '../../entities/transaction.entity';
import {
  canReadPrivate,
  PRIVATE_PLACEHOLDER,
  readablePrivateSql,
  redactPrivate,
} from './transaction-privacy.util';

/**
 * Money paid back for part of an expense (`reimbursement_of_id`) is money back for what was bought:
 * linking files it under the expense's category (`categoryForRepayment`) and it lowers spending as a
 * refund does (`refundSql`). Every list by payee counts it the same way, under the expense's payee,
 * where it nets against the purchase: the person who paid back is not a negative spender, and the
 * shares add up to 100% (#1813). The expense is read as the viewer may read it: another member's
 * private expense keeps its merchant to itself, and so does another member's private repayment.
 */

/** The alias the expense joins under (none of `repaidExpenseCountsSql`'s aliases). */
export const PAID_BACK = 'paid_back';

/** Left-joins the expense a row pays back, within the row's workspace (`select` loads it on the entity). */
export function joinPaidBack<
  Q extends {
    leftJoin(property: string, alias: string, condition: string): Q;
    leftJoinAndSelect(property: string, alias: string, condition: string): Q;
  },
>(query: Q, alias: string, { select = false }: { select?: boolean } = {}): Q {
  const condition = `${PAID_BACK}.workspaceId = ${alias}.workspaceId`;
  return select
    ? query.leftJoinAndSelect(`${alias}.reimbursementOf`, PAID_BACK, condition)
    : query.leftJoin(`${alias}.reimbursementOf`, PAID_BACK, condition);
}

/** Raw SQL, by column name: the column of the row whose payee a row counts under. */
export function payeeColumnSql(alias: string, column: string): string {
  return `(CASE WHEN ${PAID_BACK}.id IS NOT NULL THEN ${PAID_BACK}.${column} ELSE ${alias}.${column} END)`;
}

/** Raw SQL: the viewer may read the row and the expense it pays back; if not, it counts under the placeholder. */
export function payeeReadableSql(alias: string): string {
  return `(${readablePrivateSql(alias)} AND (${PAID_BACK}.id IS NULL OR ${readablePrivateSql(PAID_BACK)}))`;
}

/** Raw SQL: the merchant a row counts under, the placeholder where the viewer may not read it. */
export function payeeNameSql(alias: string): string {
  return `(CASE WHEN ${payeeReadableSql(alias)} THEN ${payeeColumnSql(alias, 'counterparty_name')} ELSE '${PRIVATE_PLACEHOLDER}' END)`;
}

/**
 * `payeeNameSql` without the join, for a filter on a query that has none: the expense is looked up
 * by a subquery, in the row's workspace. Bound like `payeeNameSql` (`:privacyViewerId`).
 */
export function payeeNameLookupSql(alias: string): string {
  const filed = 'filed_under';
  const expenseName = `(SELECT CASE WHEN ${readablePrivateSql(filed)} THEN ${filed}.counterparty_name ELSE '${PRIVATE_PLACEHOLDER}' END FROM transactions ${filed} WHERE ${filed}.id = ${alias}.reimbursement_of_id AND ${filed}.workspace_id = ${alias}.workspace_id)`;
  return `(CASE WHEN ${readablePrivateSql(alias)} THEN (CASE WHEN ${alias}.reimbursement_of_id IS NULL THEN ${alias}.counterparty_name ELSE ${expenseName} END) ELSE '${PRIVATE_PLACEHOLDER}' END)`;
}

/**
 * For a loaded row (already redacted, its `reimbursementOf` joined): the row whose payee it counts
 * under, redacted for the viewer. Another member's private repayment stays as it is.
 */
export function payeeRowOf(row: Transaction, viewerMemberId: string | null): Transaction {
  const expense = row.reimbursementOf;
  if (!(expense && canReadPrivate(row, viewerMemberId))) return row;
  return redactPrivate(expense, viewerMemberId);
}
