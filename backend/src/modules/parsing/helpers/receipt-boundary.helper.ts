import { findDocumentDate } from '../../../common/utils/document-date.util';
import { isTotalLine } from '../../../common/utils/receipt-figures.util';
import { purchaseLines } from './page-number-line.helper';

/** A heading such as a shop's name: letters and no figures, and not a total. */
const isHeading = (line: string) =>
  /\p{L}{2}/u.test(line) && !/\d/.test(line) && !isTotalLine(line);

/**
 * A line that states a total with its figure, on it or on the next line.
 * A column header ("Description Qty Total") names a total but states none.
 */
const statesTotal = (lines: string[]) =>
  lines.some(
    (line, index) =>
      isTotalLine(line) && (/\d/.test(line) || /^\p{Sc}?\s*\d/u.test(lines[index + 1] ?? '')),
  );

/**
 * Every day a text's document date can be: an ambiguous "11/05/2026" is
 * either 11 May or 5 November, and this check does not know which.
 */
function possibleDays(text: string): number[] {
  const found = findDocumentDate(text);
  if (!found) {
    return [];
  }
  const days = [found.date.getTime()];
  if (found.ambiguous) {
    const monthFirst = findDocumentDate(text, { monthFirst: true });
    if (monthFirst) {
      days.push(monthFirst.date.getTime());
    }
  }
  return days;
}

const sameLine = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

/**
 * Whether a later page of a scan starts another receipt rather than going on
 * with the pages read so far: it prints a date of its own that cannot be
 * theirs, or both state a total and this page opens with a heading they do
 * not print. One record must never mix two documents, such as one shop's name
 * and date with another's total.
 */
export function startsAnotherReceipt(readSoFar: string, page: string): boolean {
  const earlierDays = possibleDays(readSoFar);
  const pageDays = possibleDays(page);
  if (earlierDays.length && pageDays.length && !pageDays.some(day => earlierDays.includes(day))) {
    return true;
  }
  const earlier = purchaseLines(readSoFar);
  const lines = purchaseLines(page);
  const [opening] = lines;
  return (
    opening !== undefined &&
    isHeading(opening) &&
    // The shop's name printed again at the top of each page.
    !earlier.some(line => sameLine(line, opening)) &&
    statesTotal(earlier) &&
    statesTotal(lines)
  );
}
