import type { PdfTextItem, PdfTextRow } from '../../../common/utils/pdf-parser.util';
import { headingWord, type LayoutColumn } from './pdf-layout-columns.helper';
import { leadingDate } from './pdf-layout-row-date.helper';
import { parseStatementAmount } from './statement-amount.helper';

/**
 * The table a user marked: its header is known by the taught words standing
 * where they stood, and its columns are the marked ones, whatever the headings
 * over them say. "Money  Money  Balance" under "Out  In" names two columns
 * with one word, and a heading set left of its figures points at the column
 * beside; the marks hold both.
 */
export interface TaughtTable {
  /** The words over each marked column, folded, and where they start. */
  header: { phrase: string; x0: number }[];
  /** The marked columns. */
  columns: LayoutColumn[];
}

/** A heading stands where it was taught, the whole table moved along, within this many points. */
const HEADING_SHIFT_SLACK = 8;
/** This share of the taught headings, and two at least, makes the line the taught header. */
const KNOWN_SHARE = 0.7;
/** Money columns closer than this at their right edge are one column. */
const SAME_EDGE = 12;
const MONEY = ['debit', 'credit', 'amount', 'balance', 'fee'];

/** Where each run of words that reads as the phrase starts. */
function startsOf(items: PdfTextItem[], phrase: string): number[] {
  return items.flatMap((item, start) => {
    let read = '';
    for (let end = start; end < items.length && read.length < phrase.length; end += 1) {
      read = [read, headingWord(items[end])].filter(Boolean).join(' ');
    }
    return read === phrase && headingWord(item) ? [item.x] : [];
  });
}

/** How far the taught header stands from where it was taught; null for any other line. */
function headerShift(row: PdfTextRow, header: TaughtTable['header']): number | null {
  const items = [...row.items].sort((a, b) => a.x - b.x);
  if (leadingDate(items) || items.some(item => parseStatementAmount(item.text) !== null)) {
    return null;
  }
  const found = header.map(({ phrase, x0 }) => startsOf(items, phrase).map(x => x - x0));
  const near = (shift: number) =>
    found.filter(shifts => shifts.some(other => Math.abs(other - shift) <= HEADING_SHIFT_SLACK))
      .length;
  const [best] = found.flat().sort((a, b) => near(b) - near(a) || Math.abs(a) - Math.abs(b));
  const known = Math.max(2, Math.ceil(header.length * KNOWN_SHARE));
  return best !== undefined && near(best) >= known ? best : null;
}

/** Whether a column the header names is one the user marked. */
function isMarked(column: LayoutColumn, marks: LayoutColumn[]): boolean {
  return marks.some(
    mark =>
      (column.x0 < mark.x1 && column.x1 > mark.x0) ||
      (MONEY.includes(column.role) &&
        MONEY.includes(mark.role) &&
        Math.abs(column.x1 - mark.x1) <= SAME_EDGE),
  );
}

/** Each reading asks of every line: a line is measured against a header once. */
const SHIFTS = new WeakMap<TaughtTable['header'], WeakMap<PdfTextRow, number | null>>();

function shiftOf(row: PdfTextRow, header: TaughtTable['header']): number | null {
  const known = SHIFTS.get(header) ?? new WeakMap<PdfTextRow, number | null>();
  SHIFTS.set(header, known);
  if (!known.has(row)) {
    known.set(row, headerShift(row, header));
  }
  return known.get(row) ?? null;
}

/**
 * Reads a line as the taught table's header: the marked columns, moved as far
 * as the header moved, and beside them the columns only the header names
 * (`read`). A second one of a marked kind is none of the row's: a fee when it
 * holds money, else text of no column.
 */
export function taughtTableReader(table: TaughtTable | undefined) {
  return (row: PdfTextRow, read: LayoutColumn[] | null): LayoutColumn[] | null => {
    const shift = table ? shiftOf(row, table.header) : null;
    if (!table || shift === null) {
      return null;
    }
    const marks = table.columns.map(column => ({
      ...column,
      x0: column.x0 + shift,
      x1: column.x1 + shift,
    }));
    const roles = new Set(marks.map(mark => mark.role));
    const others = (read ?? [])
      .filter(column => !isMarked(column, marks))
      .map(column => {
        const taken = roles.has(column.role);
        const spare = MONEY.includes(column.role) ? ('fee' as const) : ('other' as const);
        return taken ? { ...column, role: spare } : column;
      });
    return [...marks, ...others].sort((a, b) => a.x0 - b.x0);
  };
}
