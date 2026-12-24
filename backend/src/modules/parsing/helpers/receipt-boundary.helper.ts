import { findDocumentDate } from '../../../common/utils/document-date.util';
import { isTotalLine } from '../../../common/utils/receipt-figures.util';

const lines = (text: string) =>
  text
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);

/** A heading such as a shop's name: letters and no figures, and not a total. */
const isHeading = (line: string) =>
  /\p{L}{2}/u.test(line) && !/\d/.test(line) && !isTotalLine(line);

/**
 * Whether a later page of a scan starts another receipt rather than going on
 * with the first: it prints a date of its own that is not the first page's,
 * or both pages print a total and this one opens with a heading of its own.
 * One record must never mix two documents, such as one shop's name and date
 * with another's total.
 */
export function startsAnotherReceipt(firstPage: string, page: string): boolean {
  const firstDate = findDocumentDate(firstPage)?.date;
  const pageDate = findDocumentDate(page)?.date;
  if (firstDate && pageDate && firstDate.getTime() !== pageDate.getTime()) {
    return true;
  }
  const [opening] = lines(page);
  return (
    lines(firstPage).some(isTotalLine) &&
    lines(page).some(isTotalLine) &&
    opening !== undefined &&
    isHeading(opening)
  );
}
