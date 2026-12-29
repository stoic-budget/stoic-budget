/** A day, month and year with dots, two digits each ("05.11.2025"), anywhere in the cell. */
const DATE_REGEX = /\d{2}\.\d{2}\.\d{4}(?:\s+\d{2}:\d{2}:\d{2})?/;

/**
 * A whole cell dated without the leading zeros ("5.11.2025", "6.1.2025 14:05").
 * Only a whole cell: "от 1.10.2025" in a purpose line is text, not a row's date.
 */
const SHORT_DATE_CELL = /^\d{1,2}\.\d{1,2}\.\d{4}(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/;

/** Whether a cell holds a padded dotted date anywhere in it: the check for cells outside the date column. */
export function hasPaddedTableDate(cell: string): boolean {
  return DATE_REGEX.test(cell);
}

/** Whether a statement table cell holds a dotted date, with or without leading zeros. */
export function isTableDateText(cell: string): boolean {
  return DATE_REGEX.test(cell) || SHORT_DATE_CELL.test(cell.trim());
}
