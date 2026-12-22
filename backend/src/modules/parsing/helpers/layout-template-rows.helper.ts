import type { PdfTextItem, PdfTextRow } from '../../../common/utils/pdf-parser.util';
import { leadingDate } from './pdf-layout-row-date.helper';
import { parseStatementAmount } from './statement-amount.helper';
import { isBalanceLabel, isTotalsLabel } from './statement-balances.helper';

/** Whether a date starts at the word `at` of a line's words, left to right ("02 Sep"). */
export const opensDate = (items: PdfTextItem[], at: number) =>
  at >= 0 && leadingDate(items.slice(at)) !== null;

interface MarkedArea {
  tag: string;
  page: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Whether the line runs through the area's height, whatever stands on it there. */
export const runsThrough = (row: PdfTextRow, area: MarkedArea) => {
  const middle = row.y + (row.items[0]?.height ?? 0) / 2;
  return row.page === area.page && middle >= area.y0 && middle <= area.y1;
};

/** Whether a word of the line has its middle inside the area. */
const crosses = (row: PdfTextRow, area: MarkedArea) =>
  row.page === area.page &&
  row.items.some(item => {
    const x = item.x + item.width / 2;
    const y = item.y + item.height / 2;
    return x >= area.x0 && x <= area.x1 && y >= area.y0 && y <= area.y1;
  });

/**
 * A transaction row of a statement being taught: its first words are a date
 * ("02 Sep"), or, on a line a Date area covers, the first words under that
 * area are: a date printed right of the text ("ACME Store  02 Sep  12.50") or
 * after the row's number ("S1001  02 Sep  ACME Store").
 */
export function datedRow(row: PdfTextRow, marked: readonly MarkedArea[]): boolean {
  const items = [...row.items].sort((a, b) => a.x - b.x);
  const texts = marked.filter(area => area.tag === 'description');
  return (
    opensDate(items, 0) ||
    marked.some(
      date =>
        date.tag === 'date' &&
        // Beside a marked description: a period in a heading is no row.
        texts.some(text => date.x0 > text.x0 || runsThrough(row, text)) &&
        crosses(row, date) &&
        opensDate(
          items,
          items.findIndex(item => item.x + item.width > date.x0 && item.x < date.x1),
        ),
    )
  );
}

/**
 * A row of a statement that prints the date once a day: the day's later
 * payments stand under a dated one, each with its words under the marked
 * description and its money. A balance or a total printed there is no row.
 */
export function undatedRow(
  row: PdfTextRow,
  marked: readonly MarkedArea[],
  rows: readonly PdfTextRow[],
): boolean {
  const items = [...row.items].sort((a, b) => a.x - b.x);
  const texts = marked.filter(area => area.tag === 'description');
  const words = items.filter(item => parseStatementAmount(item.text) === null);
  const text = words.map(item => item.text).join(' ');
  const isUnderText = texts.some(
    area => words[0] && words[0].x + words[0].width / 2 >= area.x0 && words[0].x <= area.x1,
  );
  return (
    isUnderText &&
    words.length < items.length &&
    !isBalanceLabel(text) &&
    !isTotalsLabel(text) &&
    rows.some(other => other.page === row.page && other.y < row.y && datedRow(other, marked))
  );
}
