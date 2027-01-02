import { normalizeNumber } from '../../../common/utils/number-normalizer.util';

/** A day, month and year with dots, two digits each ("05.11.2025"), anywhere in the cell. */
const DATE_REGEX = /\d{2}\.\d{2}\.\d{4}(?:\s+\d{2}:\d{2}:\d{2})?/;

/**
 * A whole cell dated without the leading zeros ("5.11.2025", "6.1.2025 14:05").
 * Only a whole cell: "от 1.10.2025" in a purpose line is text, not a row's date.
 */
const SHORT_DATE_CELL = /^\d{1,2}\.\d{1,2}\.\d{4}(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/;

/**
 * A cell that is an amount: no word or "№" before the number, only an ISO code
 * or "US$" ("US$ 15.00", "KZT 15,00"), and no digits after it, so any currency
 * word or mark may follow ("15,00 руб.", "15,00 тенге", "15.00 Dr", "15,00*").
 */
const FIGURE_CELL = /^(?:US\$|[A-Z]{3}(?=[\s\d+-]))?[^\p{L}№\d.,]*\d[\d\s.,']*[^\d]*$/u;
const isMoney = (cell: string) =>
  FIGURE_CELL.test(cell.trim()) && !DATE_REGEX.test(cell) && !!normalizeNumber(cell);

/**
 * A cell holding a padded dotted date, for a row whose date column is empty.
 * A purpose or counterparty line that quotes a date ("от 01.10.2025", or
 * "01.10.2025" wrapped onto its own line) is text, not the row's date, so the
 * purpose and counterparty columns are skipped. Not in a row with money of its
 * own: that is a transaction dated only in its text, as a fee line ("Комиссия
 * за перевод 04.11.2025 | 15,00") can be. Its money stands in the debit or
 * credit column, or past the header's `width`, where a page whose columns
 * shifted puts it.
 */
export function paddedDateOutside(
  row: string[],
  columns: { purpose?: number; counterparty?: number; debit?: number; credit?: number },
  width = row.length,
): string | undefined {
  const { purpose, counterparty, debit, credit } = columns;
  const ownMoney = row.some(
    (cell, at) => (at === debit || at === credit || at >= width) && isMoney(cell),
  );
  const skip = ownMoney ? [] : [purpose, counterparty];
  return row.find((cell, index) => !skip.includes(index) && DATE_REGEX.test(cell));
}

/** Whether a statement table cell holds a dotted date, with or without leading zeros. */
export function isTableDateText(cell: string): boolean {
  return DATE_REGEX.test(cell) || SHORT_DATE_CELL.test(cell.trim());
}
