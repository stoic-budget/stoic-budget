import { normalizeNumber } from './number-normalizer.util';

/** How a receipt prints its figures, shared by the scan and the e-mail readers. */

// Indian groups (1,23,456) first, then groups of three, then a bare run of digits.
const WHOLE = "(?:\\d{1,2}(?:,\\d{2})+,\\d{3}|\\d{1,3}(?:[\\s.,'’]\\d{3})+|\\d+)";

// Never stops inside a run of digits: "1234.56" is one figure, not "123" and "4.56".
export const NUMBER_PATTERN = `-?${WHOLE}(?:[.,]\\d{1,2})?(?!\\d)`;

const INDIAN = /^\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d{1,2})?$/;

/** A printed figure as the amount parser reads it: no sign, apostrophes or Indian groups. */
export const plainFigure = (figure: string): string => {
  const unsigned = figure.replace(/^-/, '').replace(/['’]/g, '');
  return INDIAN.test(unsigned) ? unsigned.replace(/,/g, '') : unsigned;
};

const DATE = /(?<!\d)\d{1,4}[./-]\d{1,2}[./-]\d{2,4}(?!\d)/g;
const NUMBERED = /[#№]\s?\d+/g;
const LONG_ID = /(?<![\d.,])\d{9,}(?![.,]?\d)/g;

/** A line without what is no amount when no currency stands by it: dates and numbers of things. */
export const withoutDatesAndIds = (line: string): string =>
  line.replace(DATE, ' ').replace(NUMBERED, ' ').replace(LONG_ID, ' ');

// Letter/digit lookarounds instead of \b: JS \b is ASCII-only, so it never matched the Cyrillic keywords.
export const TOTAL_KEYWORD_REGEX =
  /(?<![\p{L}\p{N}_])(grand\s*total|total\s*amount|amount\s*(due|charged|paid|to\s*pay)|total|итого|сумма|всего|к\s*оплате|оплата|celkem)(?![\p{L}\p{N}_])/iu;

// Totals of something else. "Total VAT included: 108" is still the total.
const OTHER_TOTAL =
  /(?<!\p{L})(?:total\s+(?:tax|vat|savings?|saved|discounts?)(?!\s+incl)|(?:итого|всего)\s+ндс)(?!\p{L})/giu;

/** Whether a line can state what the receipt comes to. */
export const isTotalLine = (line: string): boolean =>
  TOTAL_KEYWORD_REGEX.test(line.replace(OTHER_TOTAL, ' '));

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
