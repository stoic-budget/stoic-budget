import { normalizeNumber } from '../../../common/utils/number-normalizer.util';

/** A day, month and year with dots, two digits each ("05.11.2025"), anywhere in the cell. */
const DATE_REGEX = /\d{2}\.\d{2}\.\d{4}(?:\s+\d{2}:\d{2}:\d{2})?/;

/**
 * A whole cell dated without the leading zeros ("5.11.2025", "6.1.2025 14:05").
 * Only a whole cell: "от 1.10.2025" in a purpose line is text, not a row's date.
 */
const SHORT_DATE_CELL = /^\d{1,2}\.\d{1,2}\.\d{4}(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/;

/** A cell that is a figure and nothing else ("15,00", "-1 000.50 KZT"), and not zero. */
const FIGURE_CELL = /^[-+]?\s*\d[\d\s.,]*(?:\s*[A-Z]{3})?$/;
const isMoney = (cell: string) => FIGURE_CELL.test(cell.trim()) && !!normalizeNumber(cell);

/**
 * A cell holding a padded dotted date, for a row whose date column is empty.
 * A purpose or counterparty line that quotes a date ("от 01.10.2025", or
 * "01.10.2025" wrapped onto its own line) is text, not the row's date, so the
 * `text` columns are skipped. Not in a row with money of its own in an
 * `amounts` column: that is a transaction dated only in its text, as a fee
 * line ("Комиссия за перевод 04.11.2025 | 15,00") can be.
 */
export function paddedDateOutside(
  row: string[],
  text: Array<number | undefined>,
  amounts: Array<number | undefined> = [],
): string | undefined {
  const ownMoney = amounts.some(at => at !== undefined && isMoney(row[at] ?? ''));
  const skip = ownMoney ? [] : text;
  return row.find((cell, index) => !skip.includes(index) && DATE_REGEX.test(cell));
}

/** Whether a statement table cell holds a dotted date, with or without leading zeros. */
export function isTableDateText(cell: string): boolean {
  return DATE_REGEX.test(cell) || SHORT_DATE_CELL.test(cell.trim());
}
