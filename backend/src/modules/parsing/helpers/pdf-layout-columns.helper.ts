import type { PdfTextItem, PdfTextRow } from '../../../common/utils/pdf-parser.util';
import { HEADINGS } from './pdf-layout-headings.helper';
import { leadingDate } from './pdf-layout-row-date.helper';
import { isAmountPart, parseStatementAmount } from './statement-amount.helper';
import { foldText } from './statement-date.helper';

export type ColumnRole =
  | 'date'
  | 'otherDate'
  | 'description'
  | 'counterparty'
  | 'debit'
  | 'credit'
  | 'amount'
  | 'balance'
  /** A fee beside the amount (already part of it): read as money so its figures are no text of the row. */
  | 'fee'
  /** A column of none of ours after the money ('Init. Br', a branch code): its words are no text of the row. */
  | 'other';

export interface LayoutColumn {
  role: ColumnRole;
  x0: number;
  x1: number;
  /** The heading as read, folded: a known phrase, or the word of an `other` column. */
  heading?: string;
  /** Words of the header no heading knows, kept beside the column they sit by. */
  extra?: string[];
}

const TEXT_ROLES: ColumnRole[] = ['date', 'otherDate', 'description', 'counterparty', 'other'];
const MONEY_ROLES: ColumnRole[] = ['debit', 'credit', 'amount', 'balance', 'fee'];

const PHRASES = new Map<string, ColumnRole>(
  (Object.entries(HEADINGS) as [ColumnRole, string[]][]).flatMap(([role, phrases]) =>
    phrases.map(phrase => [phrase, role] as [string, ColumnRole]),
  ),
);
const wordCount = (phrase: string) => phrase.split(' ').length;
const LONGEST_PHRASE = Math.max(...Array.from(PHRASES.keys(), wordCount));

/** Gap under which a stray word ("(-)", "($)") belongs to the heading beside it. */
const ATTACH_GAP = 8;

/** A heading's words, folded, without colons and the unit in brackets ("Balance ($)"). */
export function headingWord(item: PdfTextItem): string {
  return (
    foldText(item.text)
      // "_DATE": the end of an underscore rule the heading was set on.
      .replace(/^_+|_+$/g, '')
      .replace(/[:]|\([^)]*\)/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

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

function matchHeading(items: PdfTextItem[], index: number, taught?: TaughtHeadings) {
  const longest = Math.max(LONGEST_PHRASE, ...Array.from(taught?.keys() ?? [], wordCount));
  for (let length = Math.min(longest, items.length - index); length > 0; length -= 1) {
    const words = items.slice(index, index + length);
    // One heading's words sit a space apart: "Deposits   Withdrawals" are two headings.
    if (words.some((word, at) => at > 0 && apart(words[at - 1], word)) || sidesBySide(words)) {
      continue;
    }
    const phrase = words.map(headingWord).filter(Boolean).join(' ');
    const role = taught?.get(phrase) ?? PHRASES.get(phrase);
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
 * are read before the built-in ones.
 */
export function readHeaderRow(row: PdfTextRow, taught?: TaughtHeadings): LayoutColumn[] | null {
  // A line that opens with a date or prints a sum of money is a row, whatever
  // its words ("06-28  POS Debit - Debit Card 2252 Transaction …  6.22-").
  const words = [...row.items].sort((a, b) => a.x - b.x);
  if (leadingDate(words) || words.some(item => parseStatementAmount(item.text) !== null)) {
    return null;
  }
  const read = readHeadingColumns(row, taught);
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

function readHeadingColumns(row: PdfTextRow, taught?: TaughtHeadings): LayoutColumn[] {
  const items = [...row.items].sort((a, b) => a.x - b.x);
  const columns: LayoutColumn[] = [];
  let pendingX0: number | null = null;
  // Words no heading knows, until a column is there to keep them.
  let strays: string[] = [];

  for (let index = 0; index < items.length; ) {
    const heading = matchHeading(items, index, taught);
    const opensWithDate = heading?.role === 'date' || heading?.role === 'otherDate';
    if (opensWithDate && columns.length === 0 && pendingX0 === null && standsApart(items, index)) {
      // "Reference Number" left of "Trans Date", well apart: a column of its own, left of the date.
      columns.push(leadingColumn(items.slice(0, index)));
      strays = [];
    }
    if (heading) {
      const last = items[index + heading.length - 1];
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

  return columns;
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

export interface AmountCell {
  role: ColumnRole;
  value: number;
  /** Printed with a leading plus ("+ $400.00"). */
  plus?: boolean;
}

export interface LaidOutRow {
  /** Words by text column, in reading order. */
  text: Partial<Record<ColumnRole, string[]>>;
  amounts: AmountCell[];
}

/** Money is right-aligned under its heading, so the right edges line up. */
const MONEY_EDGE_TOLERANCE = 30;
/** Words of one printed amount ("1", "200,45", "$") sit closer than this. */
const AMOUNT_WORD_GAP = 7;

/** Slack, in points, around a money heading for a dash set under it. */
const EMPTY_CELL_SLACK = 8;

/**
 * A dash under a money heading, or set where right-aligned figures end
 * under it, past every text heading: an empty money cell.
 */
function underMoneyHeading(word: PdfTextItem, columns: LayoutColumn[]): boolean {
  const under = columns.some(
    column =>
      MONEY_ROLES.includes(column.role) &&
      word.x < column.x1 + EMPTY_CELL_SLACK &&
      word.x + word.width > column.x0 - EMPTY_CELL_SLACK,
  );
  const pastText = columns
    .filter(column => TEXT_ROLES.includes(column.role))
    .every(column => word.x > column.x1);
  return under || (pastText && moneyColumnFor(word.x, word.x + word.width, columns) !== null);
}

function moneyColumnFor(x0: number, x1: number, columns: LayoutColumn[]): LayoutColumn | null {
  const money = columns.filter(column => MONEY_ROLES.includes(column.role));
  const candidates = money
    .map(column => ({ column, distance: Math.abs(column.x1 - x1) }))
    .sort((a, b) => a.distance - b.distance);
  const best = candidates[0];
  if (best && best.distance <= MONEY_EDGE_TOLERANCE) {
    return best.column;
  }
  // A figure set well past its heading's right edge ("BALANCE" over figures
  // ending 44pt further right) still starts under that heading, and no other.
  const under = money.filter(column => x0 < column.x1 && x1 > column.x0);
  return under.length === 1 ? under[0] : null;
}

/** Text this far right of a date heading is no part of the date. */
const DATE_CELL_GAP = 12;

/**
 * The text column a word starts in. A date column holds the date alone: a word
 * well right of its heading belongs to the column after it, whose heading may
 * be centred over a cell that starts further left ("Particulars" over text at
 * the date's right).
 */
function textColumnFor(x: number, columns: LayoutColumn[]): ColumnRole {
  const text = columns.filter(column => TEXT_ROLES.includes(column.role));
  const owner = [...text].reverse().find(column => column.x0 <= x + 4) ?? text[0];
  const isDate = owner?.role === 'date' || owner?.role === 'otherDate';
  const next = text.find(column => column.x0 > (owner?.x1 ?? 0) && column.role !== owner?.role);
  if (isDate && next && x > owner.x1 + DATE_CELL_GAP) {
    return next.role;
  }
  // A table of dates and amounts alone ("Date  Serial #  Amount") keeps its words in the row's
  // text; one with a text column of its own leaves a value date's out of it.
  const textless = !text.some(column => column.role === 'description');
  return isDate && !next && textless ? 'description' : (owner?.role ?? 'description');
}

/**
 * Splits a row's words into columns. Neighbouring words that together read as
 * an amount ("10 750,00 $") are one money cell when their right edge sits
 * under a money heading; everything else goes to the text column it starts in.
 */
export function layOutRow(items: PdfTextItem[], columns: LayoutColumn[]): LaidOutRow {
  const sorted = [...items].sort((a, b) => a.x - b.x);
  const result: LaidOutRow = { text: {}, amounts: [] };

  for (let index = 0; index < sorted.length; ) {
    const cell = moneyCellAt(sorted, index, columns);
    if (cell) {
      // A figure OCR misread ("3541" for "35.41") is no amount, and no text either.
      if (cell.amount) {
        result.amounts.push(cell.amount);
      }
      index = cell.end;
      continue;
    }
    const word = sorted[index];
    // A dash under a money heading marks the cell empty ("SALARY  -  1,119.00"): no text.
    if (/^[-–—]$/.test(word.text) && underMoneyHeading(word, columns)) {
      index += 1;
      continue;
    }
    const role = textColumnFor(word.x, columns);
    result.text[role] = [...(result.text[role] ?? []), word.text];
    index += 1;
  }

  return result;
}

/** The amount whose words start at `start`, if it sits under a money heading. */
function moneyCellAt(sorted: PdfTextItem[], start: number, columns: LayoutColumn[]) {
  let end = start;
  while (
    end < sorted.length &&
    isAmountPart(sorted[end].text) &&
    (end === start ||
      sorted[end].x - (sorted[end - 1].x + sorted[end - 1].width) <= AMOUNT_WORD_GAP)
  ) {
    end += 1;
  }
  const run = sorted.slice(start, end);
  // A bare "ACH" or "USD" with no figure beside it is a word, not an amount.
  if (!run.some(item => /\d/.test(item.text))) {
    return null;
  }
  const value = parseStatementAmount(run.map(item => item.text).join(' '));
  const last = run[run.length - 1];
  const column = moneyColumnFor(run[0].x, last.x + last.width, columns);
  if (!column) {
    return null;
  }
  return {
    amount:
      value === null
        ? null
        : { role: column.role, value, ...(run[0].text.startsWith('+') && { plus: true }) },
    end,
  };
}
