import type { Transaction } from '../../entities/transaction.entity';
import { vatSideOfRow } from '../tax/vat-figures';
import type { DatevIssue } from './datev.service';
import { automaticRate, type DatevChart } from './datev-accounts';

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
