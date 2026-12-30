/** A day, month and year with dots, two digits each ("05.11.2025"), anywhere in the cell. */
const DATE_REGEX = /\d{2}\.\d{2}\.\d{4}(?:\s+\d{2}:\d{2}:\d{2})?/;

/**
 * A whole cell dated without the leading zeros ("5.11.2025", "6.1.2025 14:05").
 * Only a whole cell: "от 1.10.2025" in a purpose line is text, not a row's date.
 */
const SHORT_DATE_CELL = /^\d{1,2}\.\d{1,2}\.\d{4}(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/;

/**
 * A cell holding a padded dotted date, for a row whose date column is empty,
 * skipping the given columns. A purpose or counterparty line that quotes a
 * date ("от 01.10.2025", or "01.10.2025" wrapped onto its own line) is text,
 * not the row's date.
 */
export function paddedDateOutside(
  row: string[],
  skip: Array<number | undefined>,
): string | undefined {
  return row.find((cell, index) => !skip.includes(index) && DATE_REGEX.test(cell));
}

/** Whether a statement table cell holds a dotted date, with or without leading zeros. */
export function isTableDateText(cell: string): boolean {
  return DATE_REGEX.test(cell) || SHORT_DATE_CELL.test(cell.trim());
}
