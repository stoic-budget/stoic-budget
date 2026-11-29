import { normalizeNumber } from '../../../common/utils/number-normalizer.util';
import { parseStatementAmount } from './statement-amount.helper';

/** The decimals a currency is written with: 2 for EUR, 3 for KWD, 0 for JPY. */
const minorUnits = (currency: string): number =>
  new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
    .maximumFractionDigits ?? 2;

/**
 * A table cell's amount, its sign wherever the bank put it: "$-12.00",
 * "USD -12.00", "12.00 DR", "1.500,00 (-)". A plain figure ("12", "1 200")
 * that is not printed the statement way still reads as a number; in a
 * currency with three decimals "-12.345" reads as -12.345, not -12 345.
 */
export function tabularAmount(value: unknown, currency?: string): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value !== 'string' || !value.trim()) {
    return null;
  }
  const options = currency ? { minorUnits: minorUnits(currency) } : {};
  return (
    parseStatementAmount(value) ?? sidedFigure(value, options) ?? normalizeNumber(value, options)
  );
}

/** "1200 DR", "12.5 CR": the side after a figure the statement reader does not take. */
function sidedFigure(value: string, options: { minorUnits?: number }): number | null {
  const match = value.trim().match(/^(.*\d)\s*\(?([CD])R\.?\)?$/i);
  if (!match) {
    return null;
  }
  const figure = normalizeNumber(match[1], options);
  if (figure === null) {
    return null;
  }
  return match[2].toUpperCase() === 'D' ? -Math.abs(figure) : Math.abs(figure);
}

/**
 * A debit or credit column's figure: the column already gives the side, so a
 * sign printed in it ("$-12.00", "-12.00") is dropped, not read as the
 * opposite side (a negative debit would be skipped as no amount at all).
 */
export function sideFigure(value: unknown, currency?: string): number | undefined {
  const amount = tabularAmount(value, currency);
  return amount ? Math.abs(amount) : undefined;
}

const DEBIT_WORDS = new Set(['af', 'debit', 'dr', 'd', 'out', 'withdrawal']);
const CREDIT_WORDS = new Set(['bij', 'credit', 'cr', 'c', 'in', 'deposit']);

/**
 * The side a separate column gives an unsigned amount: ING's "Af"/"Bij",
 * "Debit"/"Credit", "DR"/"CR". Null when the cell says neither.
 */
export function amountSide(value: unknown): 'debit' | 'credit' | null {
  const word = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\.$/, '');
  if (DEBIT_WORDS.has(word)) {
    return 'debit';
  }
  return CREDIT_WORDS.has(word) ? 'credit' : null;
}

/** A date written as one run of digits, year first: "20260302" (ING, many exports). */
export function compactDate(value: unknown): Date | null {
  const match = String(value ?? '')
    .trim()
    .match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!match) {
    return null;
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date
    : null;
}
