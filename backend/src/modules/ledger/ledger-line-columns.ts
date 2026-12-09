import { fromMinor, toMinor } from '../../common/utils/money.util';
import { amountScaleOf } from '../../contracts/common/currency-minor-units';
import type { BaseLine, Side } from './ledger-posting.rules';

/**
 * Decimals a booked rate keeps: the scale of `journal_lines.fx_rate` and of every stored exchange
 * rate, so the base amount is converted at the rate the line records.
 */
export const LEDGER_FX_SCALE = 12;

/** Column values for a `journal_lines` row. Decimals go out as strings, exact. */
export function toLineColumns(line: BaseLine, baseCurrency: string) {
  const amountDecimals = amountScaleOf(line.currency);
  const baseDecimals = amountScaleOf(baseCurrency);
  const amount = fromMinor(line.amountMinor, line.currency).toFixed(amountDecimals);
  const base = fromMinor(line.baseMinor, baseCurrency).toFixed(baseDecimals);
  const zero = (0).toFixed(amountDecimals);
  const baseZero = (0).toFixed(baseDecimals);
  return {
    accountId: line.accountId,
    debit: line.side === 'debit' ? amount : zero,
    credit: line.side === 'credit' ? amount : zero,
    currency: line.currency,
    baseDebit: line.side === 'debit' ? base : baseZero,
    baseCredit: line.side === 'credit' ? base : baseZero,
    fxRate: line.fxRate.toFixed(LEDGER_FX_SCALE),
    categoryId: line.categoryId ?? null,
    branchId: line.branchId ?? null,
  };
}

/** Reads a stored `journal_lines` row back into a BaseLine, for comparison and reversal. */
export function fromLineColumns(
  row: {
    accountId: string;
    debit: string | number;
    credit: string | number;
    currency: string;
    baseDebit: string | number;
    baseCredit: string | number;
    fxRate: string | number;
    categoryId: string | null;
    branchId: string | null;
  },
  baseCurrency: string,
): BaseLine {
  const debit = toMinor(row.debit, row.currency);
  const credit = toMinor(row.credit, row.currency);
  const baseDebit = toMinor(row.baseDebit, baseCurrency);
  // A revaluation line has no document amount; its base amount gives the side.
  const side: Side = debit > 0 || (credit === 0 && baseDebit > 0) ? 'debit' : 'credit';
  return {
    accountId: row.accountId,
    side,
    amountMinor: side === 'debit' ? debit : credit,
    currency: row.currency,
    baseMinor: side === 'debit' ? baseDebit : toMinor(row.baseCredit, baseCurrency),
    fxRate: Number(row.fxRate),
    categoryId: row.categoryId,
    branchId: row.branchId,
  };
}

/** A decimal string with the currency's own digits: 12.345 for KWD, 12.35 for USD, 1500 for JPY. */
export const decimalOf = (value: number, currency?: string | null): string =>
  value.toFixed(amountScaleOf(currency));

/** A stored or typed amount in the currency's own digits: 12.3450 is 12.345 for KWD. */
export const tidy = (value: number | string, currency?: string | null): string =>
  decimalOf(fromMinor(toMinor(value, currency), currency), currency);

/** `left - right` in whole minor units of the currency, as a decimal string. */
export const differenceOf = (
  left: number | string,
  right: number | string,
  currency?: string | null,
): string =>
  decimalOf(fromMinor(toMinor(left, currency) - toMinor(right, currency), currency), currency);

/** Minor units of the currency as a decimal string in its own digits. */
export const decimalFromMinor = (minor: number, currency?: string | null): string =>
  decimalOf(fromMinor(minor, currency), currency);
