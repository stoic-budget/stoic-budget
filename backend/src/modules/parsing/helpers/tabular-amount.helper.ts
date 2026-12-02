import { normalizeNumber } from '../../../common/utils/number-normalizer.util';
import { minorUnitsOf } from '../../../contracts/common/currency-minor-units';
import { type DecimalMark, detectDecimalMark } from '../../entity-imports/apps/app-amounts';
import { parseStatementAmount } from './statement-amount.helper';

/**
 * A table cell's amount, its sign wherever the bank put it: "$-12.00",
 * "USD -12.00", "12.00 DR", "1.500,00 (-)". A plain figure ("12", "1 200")
 * that is not printed the statement way still reads as a number. Given the
 * row's currency, a three-decimal one reads "-12.345" as -12.345 (#1139).
 */
export function tabularAmount(
  value: unknown,
  currency?: string,
  decimalMark: DecimalMark = '.',
): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value !== 'string' || !value.trim()) {
    return null;
  }
  const options = { minorUnits: minorUnitsOf(currency) };
  // A three-decimal file that writes a decimal comma ("1 234,567" TND): its
  // marks swap, so the dot rule below reads it (#1139).
  const text =
    options.minorUnits > 2 && decimalMark === ','
      ? value.replace(/\./g, '').replace(/,/g, '.')
      : value;
  return parseStatementAmount(text) ?? sidedFigure(text, options) ?? normalizeNumber(text, options);
}

/** The mark a three-decimal file reads with, whether a figure said it for sure, and a figure that left it open. */
export interface DecimalMarkReading {
  mark: DecimalMark;
  /** The file settles the mark: a sure figure, or hints that agree with no figure reading the other mark. */
  sure: boolean;
  /** The first figure with one mark before exactly three digits ("1,500"): a decimal or thousands? */
  example?: string;
}

// A numeric cell (Excel) is a number whatever the file's mark: it neither votes nor is asked about.
const splitFigure = (value: unknown) =>
  (typeof value === 'number'
    ? null
    : /^(.*?)([.,])(\d+)$/.exec(
        String(value ?? '')
          .replace(/[^\d.,\s]/g, '')
          .trim(),
      )) as unknown as [string, string, DecimalMark, string] | null;

/** One mark before exactly three digits, nothing else to say which it is: "1,500", "12.345". */
const isOpenFigure = ([, whole, mark, fraction]: [string, string, DecimalMark, string]): boolean =>
  fraction.length === 3 &&
  !whole.includes(mark) &&
  !/[\s.,]/.test(whole) &&
  !/^\d{4,}$/.test(whole);

/**
 * The decimal mark of a file in a three-decimal currency, where "12,345" or
 * "1,500" alone say nothing. A figure says it for sure with both marks
 * ("1.234,567": the last), with spaces grouping before a mark ("1 234,567"),
 * with four or more digits before a lone mark ("1234,567"), or by repeating a
 * mark that then groups ("1,234,567"); those decide. One or two digits after
 * a mark ("0,50") only hint, and a hint does not hold against a figure that
 * reads the other mark before three digits ("-12.345"); where no such figure
 * contradicts them, hints that agree settle it too ("-12,345" with "0,50": a
 * thousands comma is not followed by two digits). The dot otherwise, as Gulf
 * banks write, with `sure` false so the person can be asked. `askAbout` limits
 * the figure named to those of rows in a three-decimal currency, one with a
 * whole part first.
 */
export function threeDecimalReading(
  values: unknown[],
  askAbout: unknown[] = values,
): DecimalMarkReading {
  const sure: DecimalMark[] = [];
  const hints: DecimalMark[] = [];
  const beforeThree = new Set<DecimalMark>();
  for (const value of values) {
    const match = splitFigure(value);
    if (!match) {
      continue;
    }
    const [, whole, mark, fraction] = match;
    const other: DecimalMark = mark === '.' ? ',' : '.';
    if (whole.includes(mark)) {
      sure.push(other);
    } else if (whole.includes(other) || /\s/.test(whole) || /^\d{4,}$/.test(whole)) {
      sure.push(mark);
    } else if (fraction.length < 3) {
      hints.push(mark);
    } else if (fraction.length === 3) {
      beforeThree.add(mark);
    }
  }
  const votes =
    sure.length > 0 ? sure : hints.filter(mark => !beforeThree.has(mark === '.' ? ',' : '.'));
  const commas = votes.filter(mark => mark === ',').length;
  const mark: DecimalMark = commas > votes.length - commas ? ',' : '.';
  const settled = sure.length > 0 || (votes.length > 0 && votes.every(vote => vote === mark));
  const open = askAbout
    .map(splitFigure)
    .filter(match => match && isOpenFigure(match)) as unknown as [
    string,
    string,
    DecimalMark,
    string,
  ][];
  const first = open.find(([, whole]) => whole !== '') ?? open[0];
  return { mark, sure: settled, example: first && `${first[1]}${first[2]}${first[3]}` };
}

export const threeDecimalMark = (values: unknown[]): DecimalMark =>
  threeDecimalReading(values).mark;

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
export function sideFigure(
  value: unknown,
  currency?: string,
  decimalMark: DecimalMark = '.',
): number | undefined {
  const amount = tabularAmount(value, currency, decimalMark);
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
