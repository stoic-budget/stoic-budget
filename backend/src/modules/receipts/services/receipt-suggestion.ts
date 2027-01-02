import { canReadPrivate } from '../../../common/utils/transaction-privacy.util';
import type { Receipt } from '../../../entities/receipt.entity';
import type { Transaction } from '../../../entities/transaction.entity';
import { isFullyPrepaid, PREPAID_LOOKBACK_DAYS } from '../../e-invoices/einvoice-summary';
import {
  type MatchCandidate,
  matchPrepaidReceipt,
  matchReceiptOrAmountDue,
  RECEIPT_MATCH_DATE_WINDOW_DAYS,
  RECEIPT_MULTI_DATE_WINDOW_DAYS,
  type ReceiptMatchInput,
  type ReceiptTransactionMatch,
  scoreCandidatesOrAmountDue,
} from './receipt-transaction-match';

const DAY_MS = 24 * 60 * 60 * 1000;

/** A candidate row with what says who may read it. */
export type CandidateRow = MatchCandidate & Pick<Transaction, 'isPrivate' | 'ownerMemberId'>;

/** The suggestion over `rows`, before anyone's privacy is considered. */
function bestMatch(
  receipt: Receipt,
  input: ReceiptMatchInput,
  rows: MatchCandidate[],
): ReceiptTransactionMatch | null {
  return isFullyPrepaid(receipt.parsedData ?? {})
    ? matchPrepaidReceipt(input, rows)
    : matchReceiptOrAmountDue(input, rows, receipt.parsedData?.einvoice?.amountDue);
}

export const suggestionWindow = (receipt: Receipt): number =>
  isFullyPrepaid(receipt.parsedData ?? {}) ? PREPAID_LOOKBACK_DAYS : RECEIPT_MULTI_DATE_WINDOW_DAYS;

/**
 * Whether one of these rows, which someone cannot read, could be the purchase:
 * one charge of its price within the date window, whatever its payee, since an
 * answer that changed with a payee would tell it. Several charges adding up to
 * the price are not searched: without payees, unrelated rows add up to almost
 * any receipt.
 */
function couldBePurchase(
  receipt: Receipt,
  input: ReceiptMatchInput,
  rows: CandidateRow[],
): boolean {
  const latest = new Date(input.date as string).getTime() + RECEIPT_MATCH_DATE_WINDOW_DAYS * DAY_MS;
  const window = isFullyPrepaid(receipt.parsedData ?? {})
    ? PREPAID_LOOKBACK_DAYS
    : RECEIPT_MATCH_DATE_WINDOW_DAYS;
  const inSpan = rows.filter(row => new Date(row.transactionDate).getTime() <= latest);
  const due = receipt.parsedData?.einvoice?.amountDue;
  return scoreCandidatesOrAmountDue(input, inSpan, due, window).length > 0;
}

/**
 * The suggestion for one person, from the rows they can read. `withheld` when
 * none fits and a row they cannot read could be the purchase.
 */
export function suggestionAmong(
  receipt: Receipt,
  input: ReceiptMatchInput,
  rows: CandidateRow[],
  memberId: string | null,
): { match: ReceiptTransactionMatch | null; withheld: boolean } {
  const match = bestMatch(
    receipt,
    input,
    rows.filter(row => canReadPrivate(row, memberId)),
  );
  const unreadable = rows.filter(row => !canReadPrivate(row, memberId));
  return { match, withheld: !match && couldBePurchase(receipt, input, unreadable) };
}
