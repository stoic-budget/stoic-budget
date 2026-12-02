import { amountScaleOf } from '@/app/lib/currency';

/**
 * The amount of a hand-typed row, signed (below zero is money out) and cut to
 * the statement's minor unit (12.345 for KWD, 12.35 for USD, whole yen); three
 * decimals when the currency is not known, which the server then checks
 * against the statement's currency (#1216).
 */
export function signedRowAmount(side: 'in' | 'out', value: number, currency?: string): number {
  const unit = currency ? 10 ** amountScaleOf(currency) : 1000;
  return Math.round((side === 'out' ? -value : value) * unit) / unit;
}
