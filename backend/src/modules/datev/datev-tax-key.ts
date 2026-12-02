import { TaxSource, type Transaction } from '../../entities/transaction.entity';
import { vatSideOfRow } from '../tax/vat-figures';
import { automaticRate, type DatevChart } from './datev-accounts';

/** What the export flags for the adviser instead of guessing. */
export type DatevIssue =
  | {
      kind: 'automatic_rate_mismatch';
      transactionId: string;
      account: string;
      accountRate: number;
      rate: number;
    }
  | { kind: 'unsupported_rate'; transactionId: string; rate: number }
  | { kind: 'mixed_rates'; transactionId: string };

/**
 * The DATEV tax key (Steuerschlüssel, 2026 table) for a row's VAT: 401/402
 * input tax at 19/7 %, 101/102 output tax, 506/507 for an EU service the
 * buyer accounts for. An automatic account takes no key — DATEV books its
 * VAT itself — but if its rate is not the row's, the row is flagged.
 *
 * The row's category's type picks the side, as on the VAT return: a
 * supplier's refund keeps the input-tax key of the purchase it undoes, and
 * money refunded to a customer the output-tax key; a private row counts by
 * the category it had before.
 */
export function datevTaxKey(
  row: Transaction,
  chart: DatevChart,
  contraAccount: string,
  issues: DatevIssue[],
): string | null {
  if (!row.taxRate || row.taxAmount === null) {
    // Invoices at several rates paid by one row (#1127): one booking row
    // carries one key. `datevTaxLines` books such a row once per rate; a row it
    // cannot split (#1219) reaches here and is flagged for the adviser.
    if (row.taxSource === TaxSource.PARSED && Number(row.taxAmount ?? 0) !== 0) {
      issues.push({ kind: 'mixed_rates', transactionId: row.id });
    }
    return null;
  }
  const rate = Number(row.taxRate.rate);
  const automatic = automaticRate(chart, contraAccount);
  if (automatic !== null) {
    if (automatic !== rate && !row.taxReverseCharge) {
      issues.push({
        kind: 'automatic_rate_mismatch',
        transactionId: row.id,
        account: contraAccount,
        accountRate: automatic,
        rate,
      });
    }
    return null;
  }
  if (rate === 0) {
    return null;
  }
  const isIncome = vatSideOfRow(row).sale;
  if (row.taxReverseCharge) {
    if (!isIncome && (rate === 19 || rate === 7)) {
      return rate === 19 ? '506' : '507';
    }
    return null;
  }
  if (rate === 19) {
    return isIncome ? '101' : '401';
  }
  if (rate === 7) {
    return isIncome ? '102' : '402';
  }
  issues.push({ kind: 'unsupported_rate', transactionId: row.id, rate });
  return null;
}
