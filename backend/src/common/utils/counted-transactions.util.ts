import { IsNull, Raw } from 'typeorm';

/**
 * Which transactions count in any number Seneca shows (balances, totals,
 * budgets, goals, forecasts, reports, tax, insights): rows a person confirmed
 * (an imported, synced or scanned row waits in Review until approved), that
 * are not suspected duplicates, are not on a statement in the trash, and are
 * not a bank-sync row the bank still holds as pending (`isPending`: shown in
 * the list, but no money has moved yet, so no balance, total or queue has it).
 *
 * Interest split off a loan payment (loans/loan-interest-row) has no statement
 * of its own: it counts only while its payment does, whatever takes the
 * payment out (Review, a duplicate flag, its statement in the trash or still
 * being read). Written so that it costs every other row next to nothing (see
 * `whilePaymentCounts`). A fee booked beside a transfer (`transferFeeOfId`,
 * transactions/helpers/transfer-fee) goes with the leg that was sent the same way,
 * and a mirror leg "transfer to account" booked with the payment it mirrors.
 *
 * Transfers between the user's own accounts are NOT excluded here: a wallet
 * balance needs them, an income/expense figure does not, so each caller that
 * sums income or spending adds `transferPairId IS NULL` itself.
 *
 * Every aggregate over transactions goes through one of these, so the rule can
 * be found (and audited) by searching for this file's names.
 */

/** For query builders, by property path: `onlyCounted(query, 't')`. */
export function onlyCounted<T extends { andWhere(where: string): T }>(query: T, alias: string): T {
  return query
    .andWhere(`${alias}.isVerified = true`)
    .andWhere(`${alias}.isDuplicate = false`)
    .andWhere(`${alias}.isPending = false`)
    .andWhere(
      `NOT EXISTS (SELECT 1 FROM statements trashed WHERE trashed.id = ${alias}.statementId AND trashed.deleted_at IS NOT NULL) AND ${whileLinkedCount(alias, rowCountedSql, BY_PROPERTY)}`,
    )
    .andWhere(whileMirroredLegCounts(`${alias}.transferPairId`, `${alias}.id`, rowCountedSql));
}

/** For raw SQL over the `transactions` table, by column name: `AND ${countedSql('t')}`. */
export function countedSql(alias: string): string {
  return `(${rowCountedSql(alias)} AND ${whileLinkedCount(alias, rowCountedSql, LINKS_BY_COLUMN)} AND ${mirroredLegCountsSql(alias)})`;
}

/** The row's own checks, without the one an interest row adds for its payment. */
function rowCountedSql(alias: string): string {
  return `(${alias}.is_verified = true AND ${alias}.is_duplicate = false AND ${alias}.is_pending = false AND NOT EXISTS (SELECT 1 FROM statements trashed WHERE trashed.id = ${alias}.statement_id AND trashed.deleted_at IS NOT NULL))`;
}

/**
 * For `find()` options: `where: countedWhere({ workspaceId })`. Two
 * alternatives, since "no statement, or a statement not in the trash" needs
 * an OR: rows without a statement, and rows whose statement is not trashed.
 */
export function countedWhere<W extends object>(where: W) {
  const base = {
    ...where,
    isVerified: true,
    isDuplicate: false,
    isPending: false,
    loanInterestOfId: Raw(column => whilePaymentCounts(column, rowCountedSql)),
    transferFeeOfId: Raw(column => whilePaymentCounts(column, rowCountedSql, 'transfer_fee_of_id')),
    // A caller that already keeps transfers out has no mirror to check.
    ...('transferPairId' in where
      ? {}
      : {
          transferPairId: Raw(column =>
            whileMirroredLegCounts(column, idBeside(column), rowCountedSql),
          ),
        }),
  };
  return [
    { ...base, statementId: IsNull() },
    { ...base, statement: { deletedAt: IsNull() } },
  ];
}

/** Statements whose rows are not yet (or never) real: still being read, or failed. */
const UNREAD_STATEMENT_STATUSES = "'error', 'processing'";

/** Raw SQL: the row (by column name) is not on a statement still being read or that failed. */
function readSql(alias: string): string {
  return `NOT EXISTS (SELECT 1 FROM statements unread WHERE unread.id = ${alias}.statement_id AND unread.status IN (${UNREAD_STATEMENT_STATUSES}))`;
}

/**
 * Which counted rows are money earned or spent, for every income and spending
 * figure (dashboard, reports, forecast, budgets, goals, insights). On top of
 * `onlyCounted`:
 * - a row from any source counts, statement or not (a cash payment, an approved
 *   receipt), but not one on a statement still processing or that failed;
 * - a crypto row counts only when it settles a bill or a receivable, or when
 *   the person counts it (`countsAsFlow`: a payment made in crypto) and it is
 *   not a transfer leg: a swap or a move between one's own wallets is neither
 *   income nor spending, and the crypto card shows those flows on its own;
 * - a row the user left out of budgets (`excludedFromBudgets`, a one-off such as
 *   a car bought from savings) is no income or spending figure's, though its
 *   account balance, net worth and tax still count it through `onlyCounted`.
 * - a balance adjustment (`notAdjustmentSql`) is no flow at all, not even a
 *   transfer: it corrects what an account holds, no money moved anywhere.
 *
 * Transfers between own accounts are left to the caller (`transferPairId IS
 * NULL`), as for `onlyCounted`: a few views show them on purpose. The
 * workspace filter is the caller's too, on the transaction itself: a row
 * without a statement has no statement to carry it.
 */
export function onlyFlows<T extends { andWhere(where: string): T }>(
  query: T,
  alias: string,
  {
    includeUnconfirmed = false,
    includeExcluded = false,
  }: {
    /**
     * Data-health counts look at what still waits too: everything but the
     * confirmation check. A pending row does not wait for anyone, so it stays out.
     */
    includeUnconfirmed?: boolean;
    /** A balance keeps rows left out of budgets: the money still moved. */
    includeExcluded?: boolean;
  } = {},
): T {
  const confirmedOrNot = (row: string) =>
    `${row}.is_duplicate = false AND NOT EXISTS (SELECT 1 FROM statements trashed WHERE trashed.id = ${row}.statement_id AND trashed.deleted_at IS NOT NULL)`;
  const counted = includeUnconfirmed
    ? query
        .andWhere(`${alias}.isDuplicate = false`)
        .andWhere(`${alias}.isPending = false`)
        .andWhere(
          `NOT EXISTS (SELECT 1 FROM statements trashed WHERE trashed.id = ${alias}.statementId AND trashed.deleted_at IS NOT NULL) AND ${whileLinkedCount(alias, confirmedOrNot, BY_PROPERTY)}`,
        )
        .andWhere(whileMirroredLegCounts(`${alias}.transferPairId`, `${alias}.id`, confirmedOrNot))
    : onlyCounted(query, alias);
  const read = counted.andWhere(
    `NOT EXISTS (SELECT 1 FROM statements unread WHERE unread.id = ${alias}.statementId AND unread.status IN (${UNREAD_STATEMENT_STATUSES})) AND ${whileLinkedCount(alias, readSql, BY_PROPERTY)}`,
  );
  return (includeExcluded ? read : read.andWhere(`${alias}.excludedFromBudgets = false`))
    .andWhere(
      settlesIfCrypto(alias, {
        cryptoWallet: 'cryptoWalletId',
        countsAsFlow: 'countsAsFlow',
        transferPair: 'transferPairId',
        reimbursementOf: 'reimbursementOfId',
      }),
    )
    .andWhere(repaidExpenseCountsSql(alias, { includeExcluded, includeUnconfirmed }))
    .andWhere(notAdjustmentSql(alias));
}

/** `onlyFlows` for raw SQL over the `transactions` table: `AND ${flowsSql('t')}`. */
export function flowsSql(alias: string): string {
  return `(${countedSql(alias)} AND ${readSql(alias)} AND ${whileLinkedCount(alias, readSql, LINKS_BY_COLUMN)} AND ${alias}.excluded_from_budgets = false AND ${settlesIfCrypto(alias, BY_COLUMN)} AND ${repaidExpenseCountsSql(alias)} AND ${notAdjustmentSql(alias, 'transfer_pair_kind')})`;
}

/**
 * Not a balance adjustment: a one-leg pair the account balance check books to
 * make the balance match the bank's. It moves the balance (`onlyCounted` keeps
 * it), but it is neither income, spending nor a transfer, so no flow, pie or
 * "money in" counts it. By property path by default, by column name for raw SQL.
 */
export function notAdjustmentSql(
  alias: string,
  column: 'transferPairKind' | 'transfer_pair_kind' = 'transferPairKind',
): string {
  return `COALESCE(${alias}.${column}, '') <> 'adjustment'`;
}

const BY_COLUMN = {
  cryptoWallet: 'crypto_wallet_id',
  countsAsFlow: 'counts_as_flow',
  transferPair: 'transfer_pair_id',
  reimbursementOf: 'reimbursement_of_id',
};

/**
 * A repayment (`reimbursement_of_id`) counts only while the expense it pays back
 * does: the expense is income or spending's (`flowsSql`; `includeExcluded` and
 * `includeUnconfirmed` as the caller asks) and not a leg of a transfer. Paying back a crypto loan
 * nobody counts, or a purchase left out of budgets, moves no figure either.
 * Built as `whilePaymentCounts` is: the list of repaid expenses that do not
 * count is made once per query over the few linked rows (a partial index), and
 * each row is probed against it. The expense's statement and bill are joined
 * rather than checked by subqueries: a subquery in the expense's filter is
 * priced again for every linked row, which pushed the dashboard's estimate past
 * `jit_above_cost` at about 2,000 links in the database. Raw SQL by column name.
 */
export function repaidExpenseCountsSql(
  alias: string,
  {
    includeExcluded = false,
    includeUnconfirmed = false,
  }: { includeExcluded?: boolean; includeUnconfirmed?: boolean } = {},
): string {
  const e = 'repaid_expense';
  const counts = [
    `${includeUnconfirmed ? '' : `${e}.is_verified = true AND `}${e}.is_duplicate = false AND ${e}.is_pending = false`,
    `(repaid_statement.id IS NULL OR (repaid_statement.deleted_at IS NULL AND repaid_statement.status NOT IN (${UNREAD_STATEMENT_STATUSES})))`,
    ...(includeExcluded ? [] : [`${e}.excluded_from_budgets = false`]),
    `${e}.transfer_pair_id IS NULL`,
    `(${e}.crypto_wallet_id IS NULL OR ${e}.counts_as_flow = true OR repaid_payment.transaction_id IS NOT NULL OR repaid_bill.id IS NOT NULL)`,
  ].join(' AND ');
  const joins = [
    `JOIN transactions ${e} ON ${e}.id = repaid_link.reimbursement_of_id`,
    `LEFT JOIN statements repaid_statement ON repaid_statement.id = ${e}.statement_id`,
    `LEFT JOIN payable_payments repaid_payment ON repaid_payment.transaction_id = ${e}.id`,
    `LEFT JOIN payables repaid_bill ON repaid_bill.linked_transaction_id = ${e}.id AND repaid_bill.deleted_at IS NULL`,
  ].join(' ');
  return `(${alias}.reimbursement_of_id IS NULL OR ${alias}.reimbursement_of_id NOT IN (SELECT ${e}.id FROM transactions repaid_link ${joins} WHERE repaid_link.reimbursement_of_id IS NOT NULL AND NOT (${counts})))`;
}

/**
 * True for every row but interest split off a loan payment, and for that one
 * while its payment (by column name) passes `paymentCheck`.
 */
function whilePaymentCounts(
  link: string,
  paymentCheck: (alias: string) => string,
  linkColumn: 'loan_interest_of_id' | 'transfer_fee_of_id' = 'loan_interest_of_id',
): string {
  // The link is checked against the payments that do NOT count among those
  // with interest split off: a list Postgres builds once per query (a hashed
  // subplan over the few linked rows, by their partial index) and probes per
  // row. The same rule as `link IS NULL OR EXISTS (payment passes)`, since an
  // interest row goes with its payment, but priced next to nothing: that
  // EXISTS cost a lookup per row (so did an anti-join), raised the planner's
  // estimate of every report query past `jit_above_cost`, and Postgres then
  // spent more time compiling the query than reading it.
  return `(${link} IS NULL OR ${link} NOT IN (SELECT interest_payment.id FROM transactions interest_link JOIN transactions interest_payment ON interest_payment.id = interest_link.${linkColumn} WHERE interest_link.${linkColumn} IS NOT NULL AND NOT (${paymentCheck('interest_payment')})))`;
}

/**
 * True for every row but a mirror ("transfer to account" booked the other leg where that account
 * had none, `transfer_pair_source = 'mirror'`), and for a mirror while the payment it mirrors
 * still counts somewhere: its leg does, or, when the leg is set aside as a duplicate, a row
 * reached through `duplicate_of_id` passes `rowCheck`. With no such row the money never left, so
 * it never arrived either. Confirming follows by a trigger.
 *
 * The way there can take three steps (`setAsideRows`): a copy in the trash points at the row that
 * stood in for the first upload, that one, trashed in turn, at the first upload's row, and that
 * one at the copy standing in now. Joined rather than walked by a recursive query, which Postgres
 * prices at a hundred lookups per leg.
 *
 * Listed once per query from the few set-aside legs (`IDX_transactions_duplicate`), as
 * `whilePaymentCounts` does, by the mirror's own id: a pair id can repeat in another workspace
 * (a restored backup keeps it), so it never picks the row.
 */
function whileMirroredLegCounts(
  pair: string,
  id: string,
  rowCheck: (alias: string) => string,
): string {
  const steps = ['leads_to_1', 'leads_to_2', 'leads_to_3'];
  const joins = steps.map(
    (step, index) =>
      `LEFT JOIN transactions ${step} ON ${step}.id = ${steps[index - 1] ?? 'set_aside_leg'}.duplicate_of_id`,
  );
  const noneCounts = steps.map(step => `(${rowCheck(step)}) IS NOT TRUE`);
  return `(${pair} IS NULL OR ${id} NOT IN (SELECT mirror_row.id FROM transactions set_aside_leg JOIN transactions mirror_row ON mirror_row.workspace_id = set_aside_leg.workspace_id AND mirror_row.transfer_pair_id = set_aside_leg.transfer_pair_id AND mirror_row.id <> set_aside_leg.id ${joins.join(' ')} WHERE set_aside_leg.is_duplicate = true AND set_aside_leg.transfer_pair_id IS NOT NULL AND mirror_row.transfer_pair_source = 'mirror' AND ${noneCounts.join(' AND ')}))`;
}

/** The same for raw SQL by column name: the ledger books a mirror by it (ledger/moved-rows). */
export function mirroredLegCountsSql(alias: string): string {
  return whileMirroredLegCounts(`${alias}.transfer_pair_id`, `${alias}.id`, rowCountedSql);
}

/** The row's id column, from the pair column TypeORM hands a `Raw` (as goals' `transactionColumn`). */
const idBeside = (pairColumn: string): string =>
  `"${pairColumn.split('.')[0].replace(/"/g, '')}"."id"`;

/** Where a row's two links live: by property path for query builders, by column for raw SQL. */
const BY_PROPERTY = { interest: 'loanInterestOfId', fee: 'transferFeeOfId' };
const LINKS_BY_COLUMN = { interest: 'loan_interest_of_id', fee: 'transfer_fee_of_id' };

/** Loan interest counts while its payment does, a transfer fee while its sent leg does. */
function whileLinkedCount(
  alias: string,
  check: (alias: string) => string,
  links: { interest: string; fee: string },
): string {
  return `${whilePaymentCounts(`${alias}.${links.interest}`, check)} AND ${whilePaymentCounts(`${alias}.${links.fee}`, check, 'transfer_fee_of_id')}`;
}

/**
 * Not a crypto row; or one the person counts (`countsAsFlow`), unless it is a
 * transfer leg (a move is never income or spending; joining a pair also clears
 * the flag in the database, so an unlink does not bring it back); or one that
 * settles a bill or a receivable, or pays back an expense (the person linked it,
 * and `repaidExpenseCountsSql` holds it to that expense). Columns by property
 * path or by column name, as the caller's SQL reads them.
 */
function settlesIfCrypto(
  alias: string,
  column: {
    cryptoWallet: string;
    countsAsFlow: string;
    transferPair: string;
    reimbursementOf: string;
  },
): string {
  return `(${alias}.${column.cryptoWallet} IS NULL OR (${alias}.${column.countsAsFlow} = true AND ${alias}.${column.transferPair} IS NULL) OR ${alias}.${column.reimbursementOf} IS NOT NULL OR ${settlesBillSql(`${alias}.id`)})`;
}

/** Raw SQL: the row (by its id expression) pays a bill or a receivable. */
export function settlesBillSql(id: string): string {
  return `(EXISTS (SELECT 1 FROM payable_payments settled WHERE settled.transaction_id = ${id}) OR EXISTS (SELECT 1 FROM payables settled_bill WHERE settled_bill.linked_transaction_id = ${id} AND settled_bill.deleted_at IS NULL))`;
}

/**
 * What a counted row moved, in its own currency: the credit of an income row, the debit of any
 * other; the `amount` column only for a row that has no such side (it can be unlike either). One
 * expression for every income and spending figure, so a screen cannot read another column.
 */
export function flowAmountSql(alias: string): string {
  return `ABS(COALESCE(CASE WHEN ${alias}.transaction_type = 'income' THEN ${alias}.credit ELSE ${alias}.debit END, ${alias}.amount, 0))`;
}

/**
 * Money coming back into a category that spending goes to (a returned jacket): income booked to an
 * expense category, or income linked as paying back an expense (`reimbursement_of_id`; linking files
 * it under that expense's category). It lowers that category's spending instead of counting as
 * income, on every screen. Raw SQL by column name; the caller keeps transfers out as for any flow.
 */
export function refundSql(alias: string): string {
  return `(${alias}.transaction_type = 'income' AND (${alias}.reimbursement_of_id IS NOT NULL OR EXISTS (SELECT 1 FROM categories refund_cat WHERE refund_cat.id = ${alias}.category_id AND refund_cat.type = 'expense')))`;
}

/** Spending: an expense row, or a refund (which counts negative, see `netFlowAmountSql`). */
export function spendingSideSql(alias: string): string {
  return `(${alias}.transaction_type = 'expense' OR ${refundSql(alias)})`;
}

/** Income: an income row that is not a refund. */
export function incomeSideSql(alias: string): string {
  return `(${alias}.transaction_type = 'income' AND NOT ${refundSql(alias)})`;
}

/** What a row adds to its direction: `flowAmountSql`, negative for a refund (it takes spending off). */
export function netFlowAmountSql(alias: string): string {
  return `(CASE WHEN ${refundSql(alias)} THEN -${flowAmountSql(alias)} ELSE ${flowAmountSql(alias)} END)`;
}

/** `refundSql` for a loaded row (its category joined). */
export function isRefundRow(row: {
  transactionType: string;
  reimbursementOfId?: string | null;
  category?: { type?: string } | null;
}): boolean {
  return (
    row.transactionType === 'income' &&
    (Boolean(row.reimbursementOfId) || row.category?.type === 'expense')
  );
}

/** `flowAmountSql` for a loaded row. */
export function flowAmountOf(row: {
  transactionType: string;
  credit?: number | string | null;
  debit?: number | string | null;
  amount?: number | string | null;
}): number {
  const side = row.transactionType === 'income' ? row.credit : row.debit;
  const value = Number(side ?? row.amount ?? 0);
  return Number.isFinite(value) ? Math.abs(value) : 0;
}
