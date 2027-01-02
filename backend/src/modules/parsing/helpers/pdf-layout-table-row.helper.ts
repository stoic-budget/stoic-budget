import type { PdfTextItem, PdfTextRow } from '../../../common/utils/pdf-parser.util';
import { type LaidOutRow, type LayoutColumn, layOutRow } from './pdf-layout-columns.helper';
import { leadingDate, startsLeftOfText } from './pdf-layout-row-date.helper';

/** A word's slack, in points, when it is placed against a column's edge. */
const COLUMN_SLACK = 4;

/**
 * The words of a row without its number: a "No." column left of the date
 * ("1 ." before "26.10.2021") numbers the rows and is no text of any.
 */
function withoutRowNumber(items: PdfTextItem[], columns: LayoutColumn[]): PdfTextItem[] {
  const date = columns.find(column => column.role === 'date');
  const first = columns.reduce<LayoutColumn | undefined>(
    (left, column) => (left && left.x0 <= column.x0 ? left : column),
    undefined,
  );
  const number = first?.role === 'other' ? first : undefined;
  // Text left of the date is no number: the date is printed right of it.
  const named = columns.find(column => !['other', 'otherDate'].includes(column.role));
  if (!(date && number) || named?.role !== 'date') {
    return items;
  }
  return items.filter(
    item => item.x < number.x0 - COLUMN_SLACK || item.x >= date.x0 - COLUMN_SLACK,
  );
}

/**
 * The date in a date column printed right of the text ("Description … Date
 * Paid  Amount"): the words under that column, read as one date.
 */
function dateRightOfText(items: PdfTextItem[], columns: LayoutColumn[]) {
  const date = columns.find(column => column.role === 'date');
  const text = columns.find(column => column.role === 'description');
  if (!(date && text && date.x0 > text.x0)) {
    return null;
  }
  const under = items.filter(
    item => item.x + item.width > date.x0 - COLUMN_SLACK && item.x < date.x1 + COLUMN_SLACK,
  );
  const found = under.length > 0 ? leadingDate(under) : null;
  return found ? { ...found, items: items.filter(item => !under.includes(item)) } : null;
}

/**
 * The value date printed beside the row's date, left of the text under no
 * heading of its own ("16.12  16.12  Card ACME"): one word printed the way
 * the row's date is, so an amount set left of the text ("11/14  21.12") is
 * none.
 */
function valueDateAfter(
  items: PdfTextItem[],
  date: { text: string; used: number },
  columns: LayoutColumn[],
): number {
  const text = columns.find(column => column.role === 'description');
  const next = items[date.used];
  const shape = (word: string) => word.replace(/\d/g, '9');
  const alike = next && date.used === 1 && shape(next.text) === shape(date.text);
  return alike && text && leadingDate([next]) && next.x + next.width <= text.x0 ? 1 : 0;
}

/** A row's date, if any, and the rest of its words by column. */
export function readTableRow(row: PdfTextRow, columns: LayoutColumn[]) {
  const items = withoutRowNumber(
    [...row.items].sort((a, b) => a.x - b.x),
    columns,
  );
  const right = dateRightOfText(items, columns);
  if (right) {
    return {
      date: { parts: right.parts, text: right.text },
      laidOut: layOutRow(right.items, columns, true),
    };
  }
  const found = leadingDate(items);
  // A date in the description column ("03/07 07:50 …", "On" wrapped onto
  // "07 Sep") opens no row; it is left out of the text all the same.
  const date = found && startsLeftOfText(items[0], columns) ? found : null;
  const used = found ? found.used + valueDateAfter(items, found, columns) : 0;
  const laidOut = layOutRow(items.slice(used), columns, date !== null);
  return { date, laidOut: date ? withDateColumnText(laidOut, columns) : laidOut };
}

/**
 * Words after a row's date still under the date heading open its text: the
 * description heading is centred over the column ("04 Jul  POS Purchase
 * Superspar …" under "Date … Description"). Not when a heading of its own
 * stands beside the date's ("Date  Code  Description": "PUR" is the code).
 */
function withDateColumnText(laidOut: LaidOutRow, columns: LayoutColumn[]): LaidOutRow {
  const lead = laidOut.text.date;
  const dateColumn = columns.find(column => column.role === 'date');
  if (!(lead && lead.length > 0) || (dateColumn?.extra?.length ?? 0) > 0) {
    return laidOut;
  }
  const { date: _date, ...text } = laidOut.text;
  return { ...laidOut, text: { ...text, description: [...lead, ...(text.description ?? [])] } };
}
