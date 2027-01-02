import { findDocumentDate } from '../../../common/utils/document-date.util';
import { normalizeNumber } from '../../../common/utils/number-normalizer.util';
import {
  isTotalLine,
  NUMBER_PATTERN,
  plainFigure,
  readTaxFigure,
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

const sameLine = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

const FIGURE = new RegExp(NUMBER_PATTERN, 'g');
const SUBTOTAL = /sub\s*-?\s*total|подитог|промежуточный\s*итог/iu;
const TAX = /(?<!\p{L})(?:tax|vat|ндс|налог)(?!\p{L})/iu;
const TIME = /(?<!\d)\d{1,2}:\d{2}(?::\d{2})?(?!\d)/g;

const CENTS = /[.,]\d{1,2}$/;

/**
 * The last figure printed on a line, without dates, times and numbers of
 * things; with `cents`, only one printed with them, as prices are when the
 * total is, so a street or a quantity ("12 Main Street", "Qty 2") is no price.
 */
function lastFigureText(line: string, cents = false): string | undefined {
  const figures = withoutDatesAndIds(line.replace(TIME, ' ')).match(FIGURE) ?? [];
  return figures.filter(figure => !cents || CENTS.test(figure)).at(-1);
}

function lastFigure(line: string, cents = false): number | undefined {
  const figure = lastFigureText(line, cents);
  return normalizeNumber(figure ? plainFigure(figure) : null) ?? undefined;
}

/**
 * What the lines of a receipt add up to: the items, whether the price is
 * printed after the name or alone on the next line, and the tax apart.
 * Totals, subtotals and a total's figure on the next line are left out.
 */
function partsOf(lines: string[], cents: boolean): { items: number; tax: number } {
  let items = 0;
  let tax = 0;
  for (const [index, line] of lines.entries()) {
    if (
      isTotalLine(line) ||
      SUBTOTAL.test(line) ||
      (FIGURE_ONLY.test(line) && isTotalLine(lines[index - 1] ?? ''))
    ) {
      continue;
    }
    if (TAX.test(line)) {
      tax += readTaxFigure(line) ?? 0;
    } else {
      items += lastFigure(line, cents) ?? 0;
    }
  }
  return { items, tax };
}

/** Whether items make a total, with the tax on top or without it (tax included in the prices). */
const makes = (total: number, { items, tax }: { items: number; tax: number }) =>
  [items, items + tax].some(sum => Math.abs(sum - total) < 0.005);

/**
 * Whether a page that repeats the shop's name goes on with the pages before
 * it: the total it states is their items plus the ones above it (40 + 10 on
 * page 1, 5 on page 2, total 55), and not its own items alone. A page whose
 * own items make its total is a receipt of its own, even when nothing on the
 * earlier pages read as an item; one that adds up to neither is not taken for
 * the same receipt either. A header printed on every page (the address) is
 * not counted.
 */
function addsUpWith(earlier: string[], lines: string[]): boolean {
  const at = totalLineIndexes(lines).at(-1);
  if (at === undefined) {
    return false;
  }
  const totalText = lastFigureText(lines[at]) ?? lastFigureText(lines[at + 1] ?? '');
  const total = normalizeNumber(totalText ? plainFigure(totalText) : null);
  if (!(totalText && total)) {
    return false;
  }
  const cents = CENTS.test(totalText);
  const above = lines.slice(0, at);
  const own = partsOf(
    above.filter(line => !earlier.some(other => sameLine(other, line))),
    cents,
  );
  // Unfiltered too: the same item bought on both receipts is no header.
  if (makes(total, own) || makes(total, partsOf(above, cents))) {
    return false;
  }
  const before = partsOf(
    earlier.filter(line => !lines.some(other => sameLine(other, line))),
    cents,
  );
  return makes(total, { items: before.items + own.items, tax: before.tax + own.tax });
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
