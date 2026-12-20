import type { ReceiptDocument, StatementMeta, Transaction } from '../types/statement-types';

/** Statements whose rows are not real yet, or never: the server's `onlyFlows` skips them. */
const UNREAD_STATEMENT_STATUSES = new Set(['processing', 'error']);

/**
 * Income or spending, as the server counts it for the tiles beside these tables
 * (`onlyFlows` with `transferPairId IS NULL`): not a leg of a transfer between
 * own accounts, not a row left out of budgets, and not a crypto row — a swap or
 * a move between own wallets — unless the person counts it (`countsAsFlow`) or
 * it pays back an expense (`reimbursementOfId`). The server also keeps a crypto
 * row that settles a bill, which the list does not say.
 */
function isFlow(transaction: Transaction): boolean {
  return (
    !transaction.transferPairId &&
    transaction.excludedFromBudgets !== true &&
    (!transaction.cryptoWalletId ||
      transaction.countsAsFlow === true ||
      Boolean(transaction.reimbursementOfId))
  );
}

/**
 * Only what a person confirmed counts in the numbers. A transaction counts once
 * it was confirmed in Review, is no longer pending at the bank, is not a
 * duplicate of another row (a scan matched to its bank row stays confirmed but
 * flagged) and is not on a statement still being read or that failed; a
 * receipt counts once approved (its transaction
 * then carries it, and the record mappers drop the duplicate).
 */
export function keepConfirmed(data: {
  transactions: Transaction[];
  receipts: ReceiptDocument[];
  statements?: StatementMeta[];
}): {
  transactions: Transaction[];
  receipts: ReceiptDocument[];
} {
  const unread = new Set(
    (data.statements ?? [])
      .filter(statement => UNREAD_STATEMENT_STATUSES.has(statement.status ?? ''))
      .map(statement => statement.id),
  );
  const isRead = (row: Transaction): boolean => !(row.statementId && unread.has(row.statementId));
  const byId = new Map(data.transactions.map(row => [row.id, row]));
  // Interest split off a loan payment counts only while its payment does. A
  // payment missing from the list is on a statement in the trash (it is deleted
  // with its interest otherwise).
  const paymentCounts = (payment: Transaction | undefined): boolean =>
    payment !== undefined &&
    payment.isVerified === true &&
    payment.isPending !== true &&
    payment.isDuplicate !== true &&
    isRead(payment);
  // Money paid back counts only while the expense it pays back does. An expense missing
  // from the list is on a statement in the trash, as a payment is.
  const repaidCounts = (expense: Transaction | undefined): boolean =>
    expense !== undefined &&
    expense.isVerified === true &&
    expense.isPending !== true &&
    expense.isDuplicate !== true &&
    isRead(expense) &&
    isFlow(expense);
  const isCounted = (row: Transaction): boolean =>
    isFlow(row) &&
    row.isDuplicate !== true &&
    isRead(row) &&
    !(row.loanInterestOfId && !paymentCounts(byId.get(row.loanInterestOfId))) &&
    !(row.reimbursementOfId && !repaidCounts(byId.get(row.reimbursementOfId)));
  // A receipt of a row that does not count stays out with its row: its original is counted already.
  const confirmed = (row: Transaction): boolean =>
    row.isVerified === true && row.isPending !== true;
  const leftOut = new Set(
    data.transactions.filter(row => !(confirmed(row) && isCounted(row))).map(row => row.id),
  );
  return {
    transactions: data.transactions.filter(
      transaction => confirmed(transaction) && isCounted(transaction),
    ),
    receipts: data.receipts.filter(
      receipt =>
        receipt.status === 'approved' &&
        !(receipt.transactionId && leftOut.has(receipt.transactionId)),
    ),
  };
}
