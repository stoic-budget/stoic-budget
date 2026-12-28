import { amountScaleOf } from '@/app/lib/currency';

/** A stored balance as a number; null when there is none. */
export const toAmount = (value: unknown): number | null =>
  value === null || value === undefined || value === '' || Number.isNaN(Number(value))
    ? null
    : Number(value);

/**
 * The closing balance the rows lead to, and whether the bank's own figure is
 * the same, both to the statement's minor unit (fils for a dinar account).
 */
export function checkClosingBalance({
  opening,
  expense,
  income,
  bank,
  currency,
}: {
  opening: number | null;
  expense: number;
  income: number;
  bank: number | null;
  currency?: string | null;
}): { closing: number | null; matches: boolean } {
  if (opening === null) return { closing: null, matches: false };
  const unit = 10 ** amountScaleOf(currency);
  const closing = Math.round((opening - expense + income) * unit) / unit;
  return { closing, matches: bank !== null && Math.abs(closing - bank) < 0.5 / unit };
}
