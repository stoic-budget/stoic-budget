import type { PdfTextItem, PdfTextRow } from '../../../common/utils/pdf-parser.util';
import {
  type ColumnRole,
  headingWord,
  type LayoutColumn,
  MONEY_ROLES,
} from './pdf-layout-columns.helper';
import { HEADINGS } from './pdf-layout-headings.helper';
import { leadingDate } from './pdf-layout-row-date.helper';
import { parseStatementAmount } from './statement-amount.helper';

/** Reads a statement's line as the header of a table, by the headings the parser knows and the taught ones. */

const PHRASES = new Map<string, ColumnRole>(
  (Object.entries(HEADINGS) as [ColumnRole, string[]][]).flatMap(([role, phrases]) =>
    phrases.map(phrase => [phrase, role] as [string, ColumnRole]),
  ),
);
const wordCount = (phrase: string) => phrase.split(' ').length;
const LONGEST_PHRASE = Math.max(...Array.from(PHRASES.keys(), wordCount));

/** Gap under which a stray word ("(-)", "($)") belongs to the heading beside it. */
const ATTACH_GAP = 8;

/** Headings a workspace taught for its own statements, folded as `headingWord` reads them. */
export type TaughtHeadings = ReadonlyMap<string, ColumnRole>;

/** The longest heading that starts at `index`, and how many words it spans. */
/**
 * Two words further apart than a few of their letters are two headings: a
 * space is about one letter wide, the gap between columns' headings wider.
 */
const PHRASE_WORD_GAP_LETTERS = 2.5;

function apart(left: PdfTextItem, right: PdfTextItem): boolean {
  const letter = (left.width + right.width) / Math.max(1, left.text.length + right.text.length);
  return right.x - (left.x + left.width) > PHRASE_WORD_GAP_LETTERS * letter;
}

/** "Soll / Haben" heads one column of S/H markers: the slash joins the two words. */
const joinedBySlash = (words: PdfTextItem[]) => words.length === 3 && words[1].text.trim() === '/';

/**
 * "Deposits  Withdrawals" side by side are two columns, money in and out,
 * however close: only stacked over each other are they one signed column's
 * heading.
 */
export function sidesBySide(words: PdfTextItem[]): boolean {
  const roles = new Set(words.map(word => PHRASES.get(headingWord(word))));
  const stacked = words.some(
    (word, at) => at > 0 && word.x < words[at - 1].x + words[at - 1].width,
  );
  return roles.has('debit') && roles.has('credit') && !stacked;
}

function matchHeading(
  items: PdfTextItem[],
  index: number,
  taught?: TaughtHeadings,
  onlyTaught = false,
) {
  const longest = Math.max(LONGEST_PHRASE, ...Array.from(taught?.keys() ?? [], wordCount));
  for (let length = Math.min(longest, items.length - index); length > 0; length -= 1) {
    const words = items.slice(index, index + length);
    // One heading's words sit a space apart: "Deposits   Withdrawals" are two headings.
    if (
      words.some((word, at) => at > 0 && apart(words[at - 1], word)) ||
      (!joinedBySlash(words) && sidesBySide(words))
    ) {
      continue;
    }
    const phrase = words.map(headingWord).filter(Boolean).join(' ');
    const role = taught?.get(phrase) ?? (onlyTaught ? undefined : PHRASES.get(phrase));
    if (role) {
      return { role, length, phrase };
    }
  }
  return null;
}

/**
 * Reads a row as a table header. Returns its columns left to right, or null
 * when the row does not look like one: it needs a money column and a date or
 * description column, and at least three headings in all. `taught` headings
 * are read before the built-in ones, or alone (`onlyTaught`).
 */
export function readHeaderRow(
  row: PdfTextRow,
  taught?: TaughtHeadings,
  onlyTaught = false,
): LayoutColumn[] | null {
  // A line that opens with a date or prints a sum of money is a row, whatever
  // its words ("06-28  POS Debit - Debit Card 2252 Transaction …  6.22-").
  const words = [...row.items].sort((a, b) => a.x - b.x);
  if (leadingDate(words) || words.some(item => parseStatementAmount(item.text) !== null)) {
    return null;
  }
  const read = readHeadingColumns(row, taught, onlyTaught);
  // "Tran Date" alone dates the rows: a transaction date is only second beside
  // a posting date. Not a value date, and not when the text comes first.
  const others = read.filter(column => column.role === 'otherDate');
  const tranDate =
    others.length === 1 && /^(?:trans?|transaction) date$/.test(others[0].heading ?? '');
  const textFirst = read.some(
    column => column.role === 'description' && column.x0 < (others[0]?.x0 ?? 0),
  );
  const columns =
    tranDate && !textFirst && !read.some(column => column.role === 'date')
      ? read.map(column => (column === others[0] ? { ...column, role: 'date' as const } : column))
      : read;
  const roles = new Set(columns.map(column => column.role));
  const hasMoney = roles.has('debit') || roles.has('credit') || roles.has('amount');
  const hasText = roles.has('date') || roles.has('description');
  const valid = columns.length >= 3 && hasMoney && (hasText || isMoneyOnlyHeader(roles, columns));
  return valid && !isSummaryGrid(columns) ? columns : null;
}

/**
 * "DATE  AMOUNT  DATE  AMOUNT  DATE  AMOUNT": a grid summing one kind of entry,
 * three or more to a line. Its figures repeat rows already read.
 */
function isSummaryGrid(columns: LayoutColumn[]): boolean {
  const dates = columns.filter(column => column.role === 'date').length;
  return dates >= 3 && columns.every(column => column.role === 'date' || column.role === 'amount');
}

/**
 * "WITHDRAWALS  DEPOSITS  BALANCE" with nothing over the date and text: the
 * rows still open with their date, and their words left of the money are the
 * text. All three money headings make it a header, not a summary line.
 */
function isMoneyOnlyHeader(roles: Set<ColumnRole>, columns: LayoutColumn[]): boolean {
  // Two balances, opening and closing, head a summary box ("Počáteční zůstatek
  // Připsáno Odepsáno Konečný zůstatek"): a table runs one.
  const balances = columns.filter(column => column.role === 'balance').length;
  return roles.has('debit') && roles.has('credit') && balances === 1;
}

/**
 * A header of dates and balances alone ("Date  Balance"), or a summary grid of
 * dates and amounts: a summary whose lines are no transactions and end the
 * table above it.
 */
export function isBalanceTableHeader(row: PdfTextRow, taught?: TaughtHeadings): boolean {
  const columns = readHeadingColumns(row, taught);
  const roles = columns.map(column => column.role);
  // Every word is a heading: a header with a column of its own kind is no summary.
  const words = columns.reduce((sum, column) => sum + wordCount(column.heading ?? ''), 0);
  const balances =
    roles.includes('balance') &&
    roles.includes('date') &&
    roles.every(role => role === 'balance' || role === 'date' || role === 'otherDate');
  return words === row.items.length && (balances || isSummaryGrid(columns));
}

function readHeadingColumns(
  row: PdfTextRow,
  taught?: TaughtHeadings,
  onlyTaught = false,
): LayoutColumn[] {
  const items = [...row.items].sort((a, b) => a.x - b.x);
  const columns: LayoutColumn[] = [];
  let pendingX0: number | null = null;
  // Words no heading knows, until a column is there to keep them.
  let strays: string[] = [];

  for (let index = 0; index < items.length; ) {
    const heading = matchHeading(items, index, taught, onlyTaught);
    const opensWithDate = heading?.role === 'date' || heading?.role === 'otherDate';
    if (opensWithDate && columns.length === 0 && pendingX0 === null && standsApart(items, index)) {
      // "Reference Number" left of "Trans Date", well apart: a column of its own, left of the date.
      columns.push(leadingColumn(items.slice(0, index)));
      strays = [];
    }
    if (heading) {
      const last = items[index + heading.length - 1];
      const before = columns[columns.length - 1];
      // "Betrag Soll / Haben": a word space apart, the two are the amount's own heading.
      if (
        isMarker(heading.role, heading.phrase) &&
        before?.role === 'amount' &&
        !apart(items[index - 1], items[index])
      ) {
        before.x1 = last.x + last.width;
        index += heading.length;
        continue;
      }
      columns.push({
        role: heading.role,
        x0: pendingX0 ?? items[index].x,
        x1: last.x + last.width,
        heading: heading.phrase,
        ...(strays.length > 0 ? { extra: strays } : {}),
      });
      pendingX0 = null;
      strays = [];
      index += heading.length;
      continue;
    }

    const previous = columns[columns.length - 1];
    if (
      previous &&
      MONEY_ROLES.includes(previous.role) &&
      items[index].x - previous.x1 > ATTACH_GAP
    ) {
      const word = headingWord(items[index]);
      columns.push({
        role: 'other',
        // Its figures are right-aligned under the heading and start left of
        // it: the column begins right after the money column before it.
        x0: previous.x1 + 1,
        x1: items[index].x + items[index].width,
        heading: word,
      });
      index += 1;
      continue;
    }
    keepUnknownWord(headingWord(items[index]), previous, strays);
    pendingX0 = attachStrayWord(
      items[index],
      columns[columns.length - 1],
      items[index + 1],
      pendingX0,
    );
    index += 1;
  }

  // With no other column for money, "Soll / Haben" heads the signed amounts, not their markers.
  if (!columns.some(column => ['debit', 'credit', 'amount'].includes(column.role))) {
    return columns.map(column =>
      isMarker(column.role, column.heading) ? { ...column, role: 'amount' } : column,
    );
  }
  return columns;
}

/** The "Soll / Haben" heading: by itself a column of S/H markers. */
function isMarker(role: ColumnRole, heading?: string): boolean {
  return role === 'other' && (heading === 'soll / haben' || heading === 'soll haben');
}

/** Words no heading knows open the header, set apart from the date heading after them. */
function standsApart(items: PdfTextItem[], first: number): boolean {
  const before = items[first - 1];
  return Boolean(before) && items[first].x - (before.x + before.width) > ATTACH_GAP;
}

function leadingColumn(words: PdfTextItem[]): LayoutColumn {
  const last = words[words.length - 1];
  return {
    role: 'other',
    x0: words[0].x,
    x1: last.x + last.width,
    heading: words.map(headingWord).filter(Boolean).join(' '),
  };
}

/** A header word no heading knows stays with the column before it, or waits for the first one. */
function keepUnknownWord(word: string, previous: LayoutColumn | undefined, strays: string[]) {
  if (word && previous) {
    previous.extra = [...(previous.extra ?? []), word];
  } else if (word) {
    strays.push(word);
  }
}

/**
 * A word that is no heading ("(-)", "($)", "Merchant") joins the heading it
 * touches: the one before it is widened in place, or the left edge is carried
 * to the heading after it. Returns the left edge still being carried.
 */
function attachStrayWord(
  item: PdfTextItem,
  previous: LayoutColumn | undefined,
  next: PdfTextItem | undefined,
  pendingX0: number | null,
): number | null {
  if (previous && pendingX0 === null && item.x - previous.x1 <= ATTACH_GAP) {
    previous.x1 = item.x + item.width;
    return null;
  }
  const touchesNext = next !== undefined && next.x - (item.x + item.width) <= ATTACH_GAP;
  return touchesNext ? (pendingX0 ?? item.x) : null;
}
