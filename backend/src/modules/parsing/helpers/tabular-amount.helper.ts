import { normalizeNumber } from '../../../common/utils/number-normalizer.util';
import { minorUnitsOf } from '../../../contracts/common/currency-minor-units';
import { detectDecimalMark } from '../../entity-imports/apps/app-amounts';
import { parseStatementAmount } from './statement-amount.helper';

/**
 * A table cell's amount, its sign wherever the bank put it: "$-12.00",
 * "USD -12.00", "12.00 DR", "1.500,00 (-)". A plain figure ("12", "1 200")
 * that is not printed the statement way still reads as a number. Given the
 * row's currency, a three-decimal one reads "-12.345" as -12.345 (#1139).
 */
export function tabularAmount(value: unknown, currency?: string): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value !== 'string' || !value.trim()) {
    return null;
  }
  const options = { minorUnits: minorUnitsOf(currency) };
  return (
    parseStatementAmount(value) ?? sidedFigure(value, options) ?? normalizeNumber(value, options)
  );
}

/** One lone mark before exactly three digits, no other mark: "1.250", "-1,250". */
const LONE_MARK = /^[^.,]*\d([.,])\d{3}(?!\d)[^.,]*$/;

/**
 * A reader of one file's amounts. A figure a mark before three digits alone
 * leaves open ("1.250": a decimal or thousands?) reads by the decimal mark
 * the rest of the file votes for (`detectDecimalMark`); every other figure
 * reads on its own, as `tabularAmount` does.
 */
export function fileAmountReader(values: string[]): (value: string | undefined) => number | null {
  const mark = detectDecimalMark(values, '.');
  return value => {
    const lone = value?.trim() ? LONE_MARK.exec(value) : null;
    if (!lone) {
      return value?.trim() ? tabularAmount(value) : null;
    }
    return lone[1] === mark
      ? normalizeNumber(value?.replace(mark, '.'), { loneDotIsDecimal: true })
      : tabularAmount(value?.replace(lone[1], ''));
  };
}

/** "1200 DR", "12.5 CR": the side after a figure the statement reader does not take. */
function sidedFigure(value: string, options: { minorUnits: number }): number | null {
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

// German Soll/Haben (S/H), Russian Дебет/Кредит, Spanish Cargo/Abono beside the English words.
const DEBIT_WORDS = new Set([
  'af',
  'debit',
  'dr',
  'd',
  'out',
  'withdrawal',
  's',
  'soll',
  'дебет',
  'cargo',
]);
const CREDIT_WORDS = new Set([
  'bij',
  'credit',
  'cr',
  'c',
  'in',
  'deposit',
  'h',
  'haben',
  'кредит',
  'abono',
]);

const sideWord = (value: unknown): string =>
  String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\.$/, '');

/**
 * "D", "C", "S", "H": a side in one letter, which may mean something else
 * beside a sign ("C" for card). "DR"/"CR" say debit and credit, like the words.
 */
export const isSideLetter = (value: unknown): boolean =>
  ['d', 'c', 's', 'h'].includes(sideWord(value));

/**
 * The side a separate column gives an unsigned amount: ING's "Af"/"Bij",
 * "Debit"/"Credit", "DR"/"CR". Null when the cell says neither.
 */
export function amountSide(value: unknown): 'debit' | 'credit' | null {
  const word = sideWord(value);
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
