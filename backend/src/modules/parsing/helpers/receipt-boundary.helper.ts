import { findDocumentDate } from '../../../common/utils/document-date.util';
import { normalizeNumber } from '../../../common/utils/number-normalizer.util';
import {
  isTotalLine,
  NUMBER_PATTERN,
  plainFigure,
  withoutDatesAndIds,
} from '../../../common/utils/receipt-figures.util';
import { purchaseLines } from './page-number-line.helper';

/** A heading such as a shop's name: letters and no figures, and not a total. */
const isHeading = (line: string) =>
  /\p{L}{2}/u.test(line) && !/\d/.test(line) && !isTotalLine(line);

/** A line that is only a figure, maybe with a currency: "40.00", "$ 40.00", "40,00 EUR". */
const FIGURE_ONLY = /^\p{Sc}?\s*\d[\d\s.,'’]*(?:\s*(?:\p{Sc}|\p{Lu}{3}))?$/u;

/**
 * Where a line states a total, by index: the figure is on it or alone on the
 * next line. A column header ("Description Qty Total") names a total but
 * states none, even above "1 Wireless Buds 40.00".
 */
const totalLineIndexes = (lines: string[]) =>
  lines.flatMap((line, index) =>
    isTotalLine(line) && (/\d/.test(line) || FIGURE_ONLY.test(lines[index + 1] ?? ''))
      ? [index]
      : [],
  );

const statesTotal = (lines: string[]) => totalLineIndexes(lines).length > 0;

const FIGURE = new RegExp(NUMBER_PATTERN, 'g');
const NOT_AN_ITEM = /sub\s*-?\s*total|tax|vat|ндс|налог|подитог/iu;

/** The last figure printed on a line, without dates and numbers of things. */
function lastFigure(line: string): number | undefined {
  const figure = withoutDatesAndIds(line).match(FIGURE)?.at(-1);
  return normalizeNumber(figure ? plainFigure(figure) : null) ?? undefined;
}

/** What item lines add up to: lines with a name and a figure, not totals, tax or a total's figure. */
const itemSum = (lines: string[]) =>
  lines
    .filter(
      (line, index) =>
        /\p{L}/u.test(line) &&
        !isTotalLine(line) &&
        !NOT_AN_ITEM.test(line) &&
        !(FIGURE_ONLY.test(line) && isTotalLine(lines[index - 1] ?? '')),
    )
    .reduce((sum, line) => sum + (lastFigure(line) ?? 0), 0);

/**
 * Whether a page that repeats the shop's name goes on with the pages before
 * it: the total it states is their items plus the ones above it (40 + 10 on
 * page 1, 5 on page 2, total 55). A page whose own items make its total, or
 * one that adds up to neither, is not taken for the same receipt.
 */
function addsUpWith(earlier: string[], lines: string[]): boolean {
  const at = totalLineIndexes(lines).at(-1);
  if (at === undefined) {
    return false;
  }
  const total = lastFigure(lines[at]) ?? lastFigure(lines[at + 1] ?? '');
  const items = itemSum(earlier) + itemSum(lines.slice(0, at));
  return total !== undefined && Math.abs(items - total) < 0.005;
}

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
 * theirs, or both state a total and this page opens with a heading, unless
 * that heading is the shop's name printed again and the figures show the page
 * finishes their receipt. One record must never mix two documents, such as one
 * shop's name and date with another's total.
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
  const opensWithHeading = opening !== undefined && isHeading(opening);
  if (!(opensWithHeading && statesTotal(earlier) && statesTotal(lines))) {
    return false;
  }
  // The shop's name printed again at the top of each page, or a second
  // receipt from the same shop: the figures tell.
  return !(earlier.some(line => sameLine(line, opening)) && addsUpWith(earlier, lines));
}
