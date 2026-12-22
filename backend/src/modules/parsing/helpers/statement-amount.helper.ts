import { normalizeNumber } from '../../../common/utils/number-normalizer.util';
import { CURRENCY_CODE_PATTERN } from './statement-currency-codes.helper';

const CURRENCY_SYMBOLS = '$€£¥₸₽₪₹฿';

/**
 * "S$", "HK$", "€", or an ISO code such as "SGD" printed next to the figure;
 * glued on only when it is a currency's code ("-3,40EUR", not the merchant in
 * "44,91LIU JO"); the koruna's "Kč" as Czech statements print it.
 */
const CURRENCY_MARK = new RegExp(
  `(?:[A-Z]{0,3}[${CURRENCY_SYMBOLS}]|\\b[A-Z]{3}\\b|(?<=\\d)(?:${CURRENCY_CODE_PATTERN})\\b|(?:\\b|(?<=\\d))Kč(?![\\p{L}]))`,
  'gu',
);

/**
 * A currency sign written with letters and glued to the figure, the sign of
 * the amount before it: "R7 822.73", "-R200.00" (rand), "RM12.00" (ringgit),
 * "Rp5.000,00" (rupiah).
 */
export const LETTER_SIGN = /(?<![A-Za-z])(?:RM|Rp|R)(?=\d)/;
const LETTER_SIGNS = new RegExp(LETTER_SIGN.source, 'g');

/**
 * A money figure as statements print it: optional sign or parentheses, digits
 * grouped by space, dot, comma or apostrophe, and exactly two decimals ("1,902.69",
 * "-1.450,77", "1 200,45", "1'234.56", "(12.00)", "100.00-", ".11" for 0.11). Requiring the decimals keeps
 * reference numbers such as "8373579" out.
 */
/** Thousands in threes, or the Indian way (lakhs and crores in twos): "1,02,801.86". */
const AMOUNT_SHAPE =
  /^[-+(]?(?:(?:\d{1,2}(?:,\d{2})+,\d{3}|\d{1,3}(?:[ .,  '’]\d{3})+|\d+)[.,]\d{2}|\.\d{2})\)?[-+]?$/;

/** Parses a printed amount, currency marks included; null when it is not one. */
/**
 * The side written after the figure: "1.500,00 (-)", "120.000,00(+)",
 * "1,000.00 Cr", "250.00 DR", "1.95 cr", glued on too: "3,193.31Cr", or in brackets: "300.00 (Dr)".
 */
const SIGN_SUFFIX = /\s*(?:\(([+-])\)|\(?(?:\b|(?<=\d))([CcDd])[Rr]\.?\)?)$/;

export function parseStatementAmount(text: string): number | null {
  const suffix = text.trim().match(SIGN_SUFFIX);
  if (suffix) {
    const value = parseStatementAmount(text.trim().slice(0, suffix.index));
    const negative = suffix[1] === '-' || suffix[2] === 'D' || suffix[2] === 'd';
    return value === null ? null : negative ? -Math.abs(value) : Math.abs(value);
  }
  const bare = text
    .replace(LETTER_SIGNS, '')
    .replace(CURRENCY_MARK, '')
    .replace(/\s+/g, ' ')
    .replace(/−/g, '-')
    .trim()
    // An en dash for the minus before the figure: "–204,40".
    .replace(/^–(?=\s?\d)/, '-')
    // The sign spaced from the figure: "+ $0.05", "- $12.89", "6.22 -".
    .replace(/^([-+])\s+(?=[\d.])/, '$1')
    .replace(/(?<=\d)\s+-$/, '-');
  if (!AMOUNT_SHAPE.test(bare)) {
    return null;
  }
  // "13.53+" keeps its sign after the figure, as "100.00-" does.
  return normalizeNumber(bare.replace(/\+$/, ''));
}

/** A sum printed without its cents: "-120", "11670", "1,200", "(500)". */
const WHOLE_SHAPE = /^[-+(−–]?(?:\d{1,3}(?:[ .,'’]\d{3})+|\d{1,9})\)?[-+]?$/;

/**
 * A whole sum, for a column known to print no cents; null when it is not one.
 * Elsewhere a figure without decimals is a code, never money.
 */
export function parseWholeAmount(text: string): number | null {
  const bare = text.replace(CURRENCY_MARK, '').trim();
  if (!WHOLE_SHAPE.test(bare)) {
    return null;
  }
  const value = Number(bare.replace(/\D/g, ''));
  return /[-−–(]/.test(bare) ? -value : value;
}

/**
 * A currency mark glued to the figure, the sign of the amount before it or
 * not: "$4,082.88", "-$503.00", "S$12.00"; or after it: "-300,00€".
 */
const GLUED_SYMBOL = new RegExp(`^([-+(−]?)[A-Z]{0,3}[${CURRENCY_SYMBOLS}](?=\\d)`);
const TRAILING_SYMBOL = new RegExp(`(?<=\\d)[${CURRENCY_SYMBOLS}]$`);
/** A currency's code glued after a figure with its decimals: "-3,40EUR" (mBank's Slovak branch), not "2026EUR". */
const TRAILING_CODE = new RegExp(`(?<=[.,]\\d{2})(?:${CURRENCY_CODE_PATTERN})$`);

/** A word that can be part of a printed amount: digits, a sign, or a currency mark. */
export function isAmountPart(word: string): boolean {
  const figure = word
    .replace(LETTER_SIGNS, '')
    .replace(GLUED_SYMBOL, '$1')
    .replace(TRAILING_SYMBOL, '')
    .replace(TRAILING_CODE, '')
    .replace(/\([+-]\)$/, '')
    .replace(/(\d)[CcDd][Rr]\.?$/, '$1');
  return (
    /^[-+(−–]?[\d.,'’]*\d[\d.,'’]*\)?[-+]?$/.test(figure) ||
    new RegExp(
      `^(?:[A-Z]{0,3}[${CURRENCY_SYMBOLS}]|[A-Z]{3}|Kč|[-+=]|\\([+-]\\)|\\(?[CcDd][Rr]\\.?\\)?)$`,
    ).test(word)
  );
}

/**
 * Every amount in a line of free text, in order. Dates have to be removed
 * first: "1 janvier 2025 10 750,00 $" would otherwise read "2025 10".
 */
export function findStatementAmounts(text: string): number[] {
  const mark = `[A-Z]{0,3}[${CURRENCY_SYMBOLS}]`;
  const figure = `(?:${LETTER_SIGN.source})?(?:\\d{1,2}(?:,\\d{2})+,\\d{3}|\\d{1,3}(?:[ .,\u00A0\u202F'’]\\d{3})+|\\d+)[.,]\\d{2}(?!\\d)`;
  // Before the figure: a sign, also in front of the currency mark ("-£250.00",
  // "- $12.89"); a spaced dash with no mark behind it only separates.
  const sign = `(?:[-+−]\\s?${mark}\\s?|[-+−])?`;
  // After it: "(-)", "DR"/"CR" (not a title, as in "45.00 Dr Smith"), or a minus ("$3.22-")
  // that is not a hyphen into a word ("12.50-ACME").
  const side =
    '(?:\\s?\\([+-]\\)|\\s?\\((?:DR|Dr|dr|CR|Cr|cr)\\.?\\)|\\s?(?:DR|Dr|dr|CR|Cr|cr)\\.?(?![A-Za-z]|\\.?\\s?[A-Za-z])|-(?![\\w-]))?';
  // "($100.00)" and "(100.00)" are money out.
  const pattern = new RegExp(`\\((?:${mark})?${figure}\\)|${sign}${figure}${side}`, 'g');
  return Array.from(text.matchAll(pattern), match => parseStatementAmount(match[0])).filter(
    (value): value is number => value !== null,
  );
}

/**
 * A line with the signs only a money figure's reader knows taken off: "250.00
 * DR", "-£250.00", "($250.00)", "−250.00". A card states what is owed with them.
 */
export function withoutDebtSigns(text: string): string {
  const mark = `[A-Z]{0,3}[${CURRENCY_SYMBOLS}]`;
  return text
    .replace(/(?<=\d[.,]\d{2})\s?\(?(?:DR|Dr|dr)\.?\)?(?![A-Za-z])/g, '')
    .replace(new RegExp(`[-−]\\s?(?=${mark})`, 'g'), '')
    .replace(/−(?=\d)/g, '')
    .replace(new RegExp(`\\(((?:${mark})?\\d[\\d .,'’]*[.,]\\d{2})\\)`, 'g'), ' $1 ');
}
