import { appDefaultCurrency } from '../../../common/utils/currency.util';
import type { ParsedStatement, ParsedTransaction } from '../interfaces/parsed-statement.interface';

/**
 * The statement's own figures with no blanks: what the parser read, else what
 * its rows give (the period, a currency), else the workspace's currency.
 */
export function completeMetadata(
  parsed: ParsedStatement,
  transactions: ParsedTransaction[],
  workspaceCurrency?: string | null,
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

  const currencyFromTransactions = transactions.find(t => t.currency)?.currency;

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
    workspaceCurrency ||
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

/** What the statement and its rows record about a currency the file may not have named (#1574). */
export const statementCurrency = {
  /** A row's currency, marked when the file named none and it took the fallback. */
  ofRow: (row: { currency?: string }, currency: string) =>
    row.currency ? { currency } : { currency, currencyAssumed: true },
  /** The statement's currency for its details; the guess is marked only when it is one. */
  details: ({ currency, currencyAssumed }: { currency: string; currencyAssumed: boolean }) =>
    currencyAssumed ? { currency, currencyAssumed } : { currency },
};
