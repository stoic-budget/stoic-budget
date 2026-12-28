import { parseTypedAmount } from '@/app/lib/contracts/money/typed';
import { amountScaleOf } from '@/app/lib/currency';
import { readTypedMoney } from '@/app/lib/typed-money';

/** "5,000" or "1.500": thousands, or a figure with three decimals ("1234.567" can only be decimals). */
const LONE_GROUP = /^[1-9]\d{0,2}[.,]\d{3}$/;

/**
 * A hand-typed figure: read as every money field reads it, in the currency's
 * decimals. With no currency three decimals are possible, so a lone group of
 * three could be thousands or decimals and is refused rather than guessed (#1853).
 */
export function readRowFigure(text: string, currency?: string): number | null {
  if (currency) {
    return readTypedMoney(text, currency);
  }
  return LONE_GROUP.test(text.trim()) ? null : parseTypedAmount(text, 3);
}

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
