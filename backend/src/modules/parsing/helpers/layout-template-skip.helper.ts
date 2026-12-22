import type { PdfTextItem, PdfTextRow } from '../../../common/utils/pdf-parser.util';
import { hasDigit, type TeachRegion, wordsIn } from './layout-template-regions.helper';
import { leadingDate } from './pdf-layout-row-date.helper';
import { parseStatementAmount } from './statement-amount.helper';
import { foldText } from './statement-date.helper';

/** What Skip areas teach: single lines, and whole tables known by their title. */
export interface SkippedLines {
  /** Words of lines that are no part of the table, folded, without figures. */
  skip: string[];
  /** Titles of tables the user skipped whole: nothing under one is read. */
  skipTables: { title: string; headed: boolean; dated?: boolean; x0?: number }[];
}

/** A skip phrase shorter than this ("cr", "-") would skip rows it was never meant for. */
const MIN_SKIP_LENGTH = 3;

/** A line's words without figures, folded. */
export const plainWords = (items: PdfTextItem[]) =>
  foldText(
    items
      .filter(item => !hasDigit(item.text))
      .map(item => item.text)
      .join(' '),
  );

const printsMoney = (items: PdfTextItem[]) =>
  items.some(item => parseStatementAmount(item.text) !== null);

/** A title printed this far from where it was taught is another line ("Fees" wrapped under a description). */
const TITLE_SHIFT = 30;

/** The line's words after its date: "09 Mar Fee summary" is titled the same next month. */
export function titleOf(items: PdfTextItem[]): string {
  return plainWords(titleWords(items));
}

function titleWords(items: PdfTextItem[]): PdfTextItem[] {
  const sorted = [...items].sort((a, b) => a.x - b.x);
  return sorted.slice(leadingDate(sorted)?.used ?? 0);
}

/**
 * What one Skip area holds. An area that opens with a line of words and goes
 * on with lines of money is a table skipped whole: its title is kept, and none
 * of its rows' words, which the marked table may print too. Any other area
 * gives each line's words. A line that is the marked table's own header is
 * never one of them.
 */
function skippedBy(
  rows: PdfTextRow[],
  region: TeachRegion,
  isHeader: (row: PdfTextRow) => boolean,
): SkippedLines {
  const lines = rows
    .filter(row => row.page === region.page && row.y >= region.y0 && row.y <= region.y1)
    .sort((a, b) => a.y - b.y)
    .map(row => ({ row, words: wordsIn([row], region) }))
    .filter(line => line.words.length > 0);
  const [first, ...rest] = lines;
  const title = first && !isHeader(first.row) && !printsMoney(first.words) && titleOf(first.words);
  if (title && title.length >= MIN_SKIP_LENGTH && rest.some(line => printsMoney(line.words))) {
    const headed = rest.some(line => isHeader(line.row));
    const sorted = [...first.words].sort((a, b) => a.x - b.x);
    const dated = leadingDate(sorted) !== null;
    const x0 = titleWords(first.words)[0]?.x;
    return { skip: [], skipTables: [{ title, headed, ...(dated && { dated }), x0 }] };
  }
  return {
    skip: lines
      .filter(line => !isHeader(line.row))
      .map(line => plainWords(line.words))
      .filter(phrase => phrase.length >= MIN_SKIP_LENGTH),
    skipTables: [],
  };
}

/** What all the Skip areas teach. */
export function skippedLines(
  rows: PdfTextRow[],
  regions: readonly TeachRegion[],
  isHeader: (row: PdfTextRow) => boolean,
): SkippedLines {
  const read = regions
    .filter(region => region.tag === 'skip')
    .map(region => skippedBy(rows, region, isHeader));
  return {
    skip: [...new Set(read.flatMap(lines => lines.skip))],
    skipTables: read.flatMap(lines => lines.skipTables),
  };
}

/** Words that carry a title on to the next page. */
const CONTINUED = /^\(?(?:cont|suite|fortsetz|forts\b|segue|continua)/;

/**
 * The skipped table a line opens, if any: its title, alone or carried on
 * ("… (continued)"), where it was taught. A row's wrapped text that starts
 * with the same words, or prints them under another column, is none; a dated
 * line is one only for a title printed with its date.
 */
export function skippedTableAt(row: PdfTextRow, tables: SkippedLines['skipTables']) {
  if (printsMoney(row.items)) {
    return undefined;
  }
  const title = titleOf(row.items);
  const x0 = titleWords(row.items)[0]?.x ?? 0;
  const isDated = leadingDate([...row.items].sort((a, b) => a.x - b.x)) !== null;
  return tables.find(
    table =>
      isDated === Boolean(table.dated) &&
      (table.x0 === undefined || Math.abs(x0 - table.x0) <= TITLE_SHIFT) &&
      (title === table.title ||
        (title.startsWith(`${table.title} `) &&
          CONTINUED.test(title.slice(table.title.length + 1)))),
  );
}
