import { appDefaultCurrency } from '../../../common/utils/currency.util';
import type { ParsedStatement, ParsedTransaction } from '../interfaces/parsed-statement.interface';

/**
 * The statement's own figures with no blanks: what the parser read, else what
 * its rows give (the period, a currency a row named), else the fallback: the
 * upload's currency, then the workspace's.
 */
export function completeMetadata(
  parsed: ParsedStatement,
  transactions: ParsedTransaction[],
  fallbackCurrency?: string | null,
): {
  accountNumber: string;
  dateFrom: Date;
  dateTo: Date;
  balanceStart: number | null;
  balanceEnd: number | null;
  currency: string;
  /** Nothing in the file named it: the currency is a fallback, not a reading. */
  currencyAssumed: boolean;
} {
  const transactionDates = transactions.map(t => t.transactionDate).filter((d): d is Date => !!d);

  const minDate =
    transactionDates.length > 0
      ? new Date(Math.min(...transactionDates.map(d => d.getTime())))
      : null;
  const maxDate =
    transactionDates.length > 0
      ? new Date(Math.max(...transactionDates.map(d => d.getTime())))
      : null;

  // A row that took the fallback names no currency of the file (#1769).
  const currencyFromTransactions = transactions.find(
    t => t.currency && !t.currencyAssumed,
  )?.currency;

  // No counterparty-account fallback here on purpose: a counterparty's
  // account number is someone else's, not this statement's own, and using
  // it (a) mislabels the statement's account in the UI and (b) makes the
  // dedup fingerprint unstable — re-parsing the same file can pick a
  // different first transaction and change which counterparty account gets
  // borrowed, breaking idempotent re-upload detection.
  const accountNumber = (parsed.metadata.accountNumber || '').trim() || 'Unknown';
  const dateFrom = parsed.metadata.dateFrom || minDate || new Date();
  const dateTo = parsed.metadata.dateTo || maxDate || dateFrom;
  const balanceStart = parsed.metadata.balanceStart ?? null;
  const balanceEnd = parsed.metadata.balanceEnd ?? null;
  const currency =
    parsed.metadata.currency ||
    currencyFromTransactions ||
    fallbackCurrency ||
    appDefaultCurrency();

  return {
    accountNumber,
    dateFrom,
    dateTo,
    balanceStart,
    balanceEnd,
    currency,
    currencyAssumed: !parsed.metadata.currency && transactions.every(t => t.currencyAssumed),
  };
}

/** One token of letters and digits, not digits alone: a code or a ticker, never a sentence. */
const CODE = /^(?=.*[A-Z])[A-Z0-9]{2,10}$/;

/** What the statement and its rows record about a currency the file may not have named (#1574). */
export const statementCurrency = {
  /**
   * A row's currency code, else the fallback, marked as assumed. Text read in
   * a code's place ("AHLUNG ACME STORE") names no currency (#1769); a code with
   * no rate ("USDT") stays itself, so a total shows a dash instead of counting it.
   */
  ofRow: (row: { currency?: string }, fallback: string) => {
    const code = String(row.currency ?? '')
      .trim()
      .toUpperCase();
    return CODE.test(code) ? { currency: code } : { currency: fallback, currencyAssumed: true };
  },
  /** The statement's currency for its details; the guess is marked only when it is one. */
  details: ({ currency, currencyAssumed }: { currency: string; currencyAssumed: boolean }) =>
    currencyAssumed ? { currency, currencyAssumed } : { currency },
};
