import { normalizeNumber } from './number-normalizer.util';

/** How a receipt prints its figures, shared by the scan and the e-mail readers. */

// Indian groups (1,23,456) first, then groups of three, then a bare run of digits.
const WHOLE = "(?:\\d{1,2}(?:,\\d{2})+,\\d{3}|\\d{1,3}(?:[\\s.,'’]\\d{3})+|\\d+)";

// Never stops inside a run of digits: "1234.56" is one figure, not "123" and "4.56".
export const NUMBER_PATTERN = `-?${WHOLE}(?:[.,]\\d{1,2})?(?!\\d)`;

const INDIAN = /^\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d{1,2})?$/;
/** Two comma groups or more ("1,234,567"): thousands, which no decimal mark could be. */
const COMMA_GROUPS = /^\d{1,3}(?:,\d{3}){2,}(?:\.\d{1,2})?$/;

/** A printed figure as the amount parser reads it: no sign, apostrophes, Indian or repeated groups. */
export const plainFigure = (figure: string): string => {
  const unsigned = figure.replace(/^-/, '').replace(/['’]/g, '');
  return INDIAN.test(unsigned) || COMMA_GROUPS.test(unsigned)
    ? unsigned.replace(/,/g, '')
    : unsigned;
};

/** A whole figure in groups of three, no decimals: "1,200", "12.345.678". */
const WHOLE_GROUPED = /^\d{1,3}(?:[.,]\d{3})+$/;

/**
 * A figure in a currency without decimals (yen, won, dong): any mark before three digits groups
 * thousands, so "¥1,200" is 1 200, not 1.2. Only a whole grouped figure: a cut piece such as
 * "1.234.56" is left for the caller's other readings.
 */
export const zeroDecimalFigure = (figure: string): string =>
  WHOLE_GROUPED.test(figure) ? figure.replace(/[.,]/g, '') : figure;

const DATE = /(?<!\d)\d{1,4}[./-]\d{1,2}[./-]\d{2,4}(?!\d)/g;
const NUMBERED = /[#№]\s?\d+/g;
const LONG_ID = /(?<![\d.,])\d{9,}(?![.,]?\d)/g;

/** A line without what is no amount when no currency stands by it: dates and numbers of things. */
export const withoutDatesAndIds = (line: string): string =>
  line.replace(DATE, ' ').replace(NUMBERED, ' ').replace(LONG_ID, ' ');

// Letter/digit lookarounds instead of \b: JS \b is ASCII-only, so it never matched the Cyrillic keywords.
export const TOTAL_KEYWORD_REGEX =
  /(?<![\p{L}\p{N}_])(grand\s*total|total\s*amount|amount\s*(due|charged|paid|to\s*pay)|total|итого|сумма|всего|к\s*оплате|оплата|celkem)(?![\p{L}\p{N}_])/iu;

/**
 * Total words of registers that end a list of items. Many of them head a net sum
 * on an invoice too, so they pick the document's total only as `totalLineTest` allows.
 */
const REGISTER_TOTAL =
  /(?<![\p{L}\p{N}_])(итог|сума|summe|zu\s+zahlen|gesamtbetrag|gesamtsumme|suma|do\s+zap[łl]aty|totaal|te\s+betalen|סה["״”']{1,2}כ)(?![\p{L}\p{N}_])/iu;

// Money handed over and given back: larger than the total without being it.
const TENDERED =
  /(?<!\p{L})(kartenzahlung|girocard|gegeben|bar|karte|karta|got[oó]wka|reszta|contant|pin|wisselgeld|rückgeld|visa|mastercard|maestro|cash|card|tender(ed)?|change|наличными|картой|безналичными|получено|сдача|готівка|решта|עודף|מזומן|אשראי)(?!\p{L})/iu;

// Totals of something else. "Total VAT included: 108" is still the total.
const OTHER_TOTAL =
  /(?<!\p{L})(?:total\s+(?:tax|vat|savings?|saved|discounts?)(?!\s+incl)|(?:итого?|всего|сумма|сума)\s+(?:ндс|пдв|податку)|totaal\s+btw|summe\s+(?:mwst|ust|steuer)|suma\s+ptu|(?:summe|totaal|suma|итого|всего|сумма|сума|total)\s+(?:(?:ersparnis|gespart|rabatt?\p{L}*|voordeel|korting\p{L}*|bonus|coupons?|opust\p{L}*|oszczędn\p{L}*|скидк\p{L}*|экономи\p{L}*|знижк\p{L}*)|(?:posten|artikel\p{L}*|aantal|pozycji|items|number|товар\p{L}*|позиц\p{L}*)(?!.*\d[.,]\d{2})))(?!\p{L})/giu;

const ownTotals = (line: string): string => line.replace(OTHER_TOTAL, ' ');

/** Whether a line can state what the receipt comes to. */
export const isTotalLine = (line: string): boolean => TOTAL_KEYWORD_REGEX.test(ownTotals(line));

/** A line of totals, of whatever: never an item, and where a list of items can end. */
export const hasTotalWord = (line: string): boolean =>
  TOTAL_KEYWORD_REGEX.test(line) || REGISTER_TOTAL.test(line);

const largestAmount = (line: string): number =>
  Math.max(
    0,
    ...Array.from(
      withoutDatesAndIds(line).matchAll(/(\d{1,3}(?:[ .,'’]\d{3})+|\d+)[.,](\d{2})(?!\d)/g),
      ([, whole, cents]) => Number(`${whole.replace(/\D/g, '')}.${cents}`),
    ),
  );

/**
 * Which lines of this document state its total. A register word does not when a
 * larger amount, other than money handed over, is printed below it: that one is
 * the total, and the register word's figure a net or partial sum.
 */
export const totalLineTest = (lines: string[]): ((line: string) => boolean) => {
  const partial = new Set<string>();
  let largestBelow = 0;
  for (const line of [...lines].reverse()) {
    const amount = largestAmount(line);
    if (!isTotalLine(line) && largestBelow > amount) {
      partial.add(line);
    }
    if (!TENDERED.test(line)) {
      largestBelow = Math.max(largestBelow, amount);
    }
  }
  return line => hasTotalWord(ownTotals(line)) && !partial.has(line);
};

const RATE = '(?:\\(?\\d{1,2}(?:[.,]\\d+)?[ \\t]?%\\)?[: \\t]*)?';
const MARK = '(?:[$€£¥₸₽₴₺₹₪₩][ \\t]?)?';

// The figure after the keyword: whole, and not the rate printed before it.
const afterKeyword = (keyword: string) =>
  new RegExp(
    `(?<!\\p{L})(?:${keyword})[:\\s]+${RATE}${MARK}(${WHOLE}(?:[.,]\\d{1,2})?)(?![.,]?\\d|\\s?%)`,
    'iu',
  );

const TAX_FIGURES = ['tax', 'vat', 'НДС', 'налог'].map(afterKeyword);
const SUBTOTAL_FIGURES = ['subtotal', 'sub\\s*-?\\s*total', 'подитог', 'промежуточный\\s*итог'].map(
  afterKeyword,
);

function firstFigure(text: string, patterns: RegExp[]): number | undefined {
  for (const pattern of patterns) {
    const figure = text.match(pattern)?.[1];
    // A lone dot before three digits stays a decimal point: "8.125" KWD.
    const value = figure ? normalizeNumber(figure, { loneDotIsDecimal: true }) : null;
    if (value !== null) {
      return value;
    }
  }
  return undefined;
}

export const readTaxFigure = (text: string): number | undefined => firstFigure(text, TAX_FIGURES);

export const readSubtotalFigure = (text: string): number | undefined =>
  firstFigure(text, SUBTOTAL_FIGURES);
