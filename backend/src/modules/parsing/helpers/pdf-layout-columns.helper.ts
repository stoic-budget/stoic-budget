import type { PdfTextItem } from '../../../common/utils/pdf-parser.util';
import { isAmountPart, parseStatementAmount, parseWholeAmount } from './statement-amount.helper';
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
  /** Its figures are printed without cents, as the marked ones are. */
  whole?: boolean;
  /** Its edges are an area a user drew over the figures, not a heading's. */
  marked?: boolean;
  /** Words of the header no heading knows, kept beside the column they sit by. */
  extra?: string[];
}

const TEXT_ROLES: ColumnRole[] = ['date', 'otherDate', 'description', 'counterparty', 'other'];
export const MONEY_ROLES: ColumnRole[] = ['debit', 'credit', 'amount', 'balance', 'fee'];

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
function underMoneyHeading(
  word: PdfTextItem,
  columns: LayoutColumn[],
  pastHeading: boolean,
): boolean {
  const end = word.x + word.width;
  const under = columns.some(
    column =>
      MONEY_ROLES.includes(column.role) &&
      word.x < column.x1 + EMPTY_CELL_SLACK &&
      end > column.x0 - EMPTY_CELL_SLACK,
  );
  const pastText = columns
    .filter(column => TEXT_ROLES.includes(column.role))
    .every(column => word.x > column.x1);
  const column =
    moneyColumnFor(word.x, end, columns) ??
    (pastHeading ? columnPastHeading(word.x, end, columns) : null);
  return under || (pastText && column !== null);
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

/**
 * A heading set flush left over figures right-aligned well past it: "1,000.00" still
 * reaches under "Balance", a narrower "960.00" starts just past its end (#1771). Such a
 * figure is that heading's when it starts within the tolerance after it and ends before
 * the next heading begins, or, past the last one, within twice the tolerance of its end.
 * An area a user drew already covers its figures: one past it is no part of it.
 */
function columnPastHeading(x0: number, x1: number, columns: LayoutColumn[]): LayoutColumn | null {
  return (
    columns.find(column => {
      if (column.marked || !MONEY_ROLES.includes(column.role)) {
        return false;
      }
      const after = columns.filter(other => other.x0 > column.x1).map(other => other.x0);
      const end = after.length > 0 ? Math.min(...after) : column.x1 + 2 * MONEY_EDGE_TOLERANCE;
      return x0 >= column.x1 && x0 - column.x1 <= MONEY_EDGE_TOLERANCE && x1 <= end;
    }) ?? null
  );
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
 * A figure just past a money heading is that column's too (#1771) on a line of
 * money: one that opens with its own date (`dated`) or holds another figure, as
 * the day's second payment does. "Ref no 2026.12" alone stays text.
 */
export function layOutRow(
  items: PdfTextItem[],
  columns: LayoutColumn[],
  dated = false,
): LaidOutRow {
  const sorted = [...items].sort((a, b) => a.x - b.x);
  const row = readWords(sorted, columns, true);
  return dated || row.amounts.length > 1 ? row : readWords(sorted, columns, false);
}

/** `pastHeading`: figures just past a money heading are read as its column's. */
function readWords(
  sorted: PdfTextItem[],
  columns: LayoutColumn[],
  pastHeading: boolean,
): LaidOutRow {
  const result: LaidOutRow = { text: {}, amounts: [] };
  const filled = new Set<ColumnRole>();

  for (let index = 0; index < sorted.length; ) {
    const cell = moneyCellAt(sorted, index, columns, pastHeading ? filled : null);
    if (cell) {
      filled.add(cell.role);
      // A figure OCR misread ("3541" for "35.41") is no amount, and no text either.
      if (cell.amount) {
        result.amounts.push(cell.amount);
      }
      index = cell.end;
      continue;
    }
    const word = sorted[index];
    // A dash under a money heading marks the cell empty ("SALARY  -  1,119.00"): no text.
    if (/^[-–—]$/.test(word.text) && underMoneyHeading(word, columns, pastHeading)) {
      index += 1;
      continue;
    }
    const role = textColumnFor(word.x, columns);
    result.text[role] = [...(result.text[role] ?? []), word.text];
    index += 1;
  }

  return result;
}

/**
 * The amount whose words start at `start`, if it sits under a money heading, or, given
 * the columns already `filled` on the row, just past the heading of one still empty.
 */
function moneyCellAt(
  sorted: PdfTextItem[],
  start: number,
  columns: LayoutColumn[],
  filled: ReadonlySet<ColumnRole> | null,
) {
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
  const text = run.map(item => item.text).join(' ');
  const last = run[run.length - 1];
  const x1 = last.x + last.width;
  const under = moneyColumnFor(run[0].x, x1, columns);
  const column = under ?? (filled ? columnPastHeading(run[0].x, x1, columns) : null);
  const value = parseStatementAmount(text) ?? (column?.whole ? parseWholeAmount(text) : null);
  // Past a heading, only an amount for a column with none yet: any other figure is text.
  if (!column || (!under && (value === null || filled?.has(column.role)))) {
    return null;
  }
  return {
    role: column.role,
    amount:
      value === null
        ? null
        : { role: column.role, value, ...(run[0].text.startsWith('+') && { plus: true }) },
    end,
  };
}
