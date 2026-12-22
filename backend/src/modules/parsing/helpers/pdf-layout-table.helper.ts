import type { PdfTextRow } from '../../../common/utils/pdf-parser.util';
import type { TaughtSection } from './layout-template-sections.helper';
import type { SkippedLines } from './layout-template-skip.helper';
import { accountHeadingAt } from './pdf-layout-account-number.helper';
import type { LayoutColumn } from './pdf-layout-columns.helper';
import { withoutRowsAfterEnd } from './pdf-layout-end-marker.helper';
import type { TaughtHeadings } from './pdf-layout-header-row.helper';
import { attachLeadInLines } from './pdf-layout-lead-in.helper';
import { appendText, isBalanceLine, openTransaction } from './pdf-layout-open-row.helper';
import { readBareAmountsAsDebits } from './pdf-layout-plus-sign.helper';
import { leadingDate, type RowDate, type RowRule, sameDayDate } from './pdf-layout-row-date.helper';
import {
  alignsWithSectionText,
  type LayoutSection,
  type SectionSign,
  type SectionTotal,
  sectionColumns,
  sectionTotal,
  signBySection,
} from './pdf-layout-sections.helper';
import { joinStackedHeaders } from './pdf-layout-stacked-header.helper';
import { neverWentThrough } from './pdf-layout-status.helper';
import {
  passesOver,
  type SkippedTable,
  type TableLines,
  tableLines,
} from './pdf-layout-table-lines.helper';
import { readTableRow } from './pdf-layout-table-row.helper';
import type { TaughtTable } from './pdf-layout-taught-table.helper';
import { readTextAbove, type TextAbove } from './pdf-layout-text-above.helper';
import { splitTwoUp } from './pdf-layout-two-up.helper';
import {
  continuesTransaction,
  groupWrappedLines,
  isNextLine,
  mergeLaidOut,
  splitOverlappingLines,
} from './pdf-layout-wrapped.helper';
import type { DateParts } from './statement-date.helper';
import { isBalanceLabel, readAccountHeading } from './statement-metadata.helper';

/**
 * Reads transactions from a statement whose table has no ruling lines, using
 * where each word sits on the page. A row that starts with a date and carries
 * an amount opens a transaction, and so does a line of text and money right
 * under one (the same day's next payment, `sameDayDate`); the lines under it,
 * up to the next one, add to its description. Dates are returned as parts: the year and the day/month
 * order are settled by the caller for the whole statement.
 */

export interface LayoutTransaction {
  date: DateParts;
  /** Printed date, kept for deciding the statement's day/month order. */
  dateText: string;
  description: string;
  /** The part of `description` printed on the dated row itself. */
  firstLine: string;
  counterparty: string;
  counterpartyAccount?: string;
  debit?: number;
  credit?: number;
  /** Signed, from a single amount column. */
  amount?: number;
  /** The amount was printed with a leading plus. */
  plusMarked?: boolean;
  /** Running balance after this row, when the table prints one. */
  balance?: number;
  /** The account heading printed above this row's table, if any. */
  account?: { accountNumber: string; currency?: string };
  /** Where the row starts on its page, in the words' own coordinates. */
  at?: { page: number; y: number };
  /** The payment's reference as the bank prints it (a Czech variable symbol). */
  documentNumber?: string;
  /** What the row moved in another currency, and the rate it was converted at. */
  amountForeign?: number;
  exchangeRate?: number;
}

/** A workspace's taught layout (layout-template.helper), read on top of the built-in one. */
export interface LayoutReading {
  /** Header phrases read before the built-in ones. */
  headings?: TaughtHeadings;
  /** Columns for rows no header was read above: a table printed without one. */
  columns?: LayoutColumn[];
  /** The marked table: its header line and columns, which its marks name whatever the headings say. */
  taught?: TaughtTable;
  /** Read no header by the built-in headings: only the marked table's, and one of its words. */
  onlyTaught?: boolean;
  /** Titles over tables of money in and of money out, marked by the user. */
  sections?: TaughtSection[];
  /** Tables the user skipped whole, by their titles. */
  skipTables?: SkippedLines['skipTables'];
  /** Lines the user marked as no part of the table: footers, totals, notes. */
  skip?: (row: PdfTextRow) => boolean;
  /** How lines become transactions; `dated` when not given. */
  rows?: RowRule;
}

/**
 * The table's transactions in page order. Pages without a header of their
 * own continue the columns of the last header seen.
 */
export function readLayoutTransactions(
  rows: PdfTextRow[],
  reading: LayoutReading = {},
): LayoutTransaction[] {
  return readLayoutTable(rows, reading).transactions;
}

/**
 * The transactions, the totals lines of the sections they were read under,
 * and the layout itself: every table header read and every section heading,
 * in page order.
 */
export function readLayoutTable(
  rows: PdfTextRow[],
  reading: LayoutReading = {},
): {
  transactions: LayoutTransaction[];
  sections: SectionTotal[];
  layout: { headers: LayoutColumn[][]; sections: SectionSign[] };
} {
  const lines = tableLines(reading);
  const { readHeader } = lines;
  const ordered = splitTwoUp(
    joinStackedHeaders(
      withoutRowsAfterEnd(
        rows
          .flatMap(splitOverlappingLines)
          .filter(row => !reading.skip?.(row))
          .sort((a, b) => a.page - b.page || a.y - b.y),
      ),
      readHeader,
      lines.isWhole,
    ),
    readHeader,
  );
  // A table marked under a header starts at it: nothing above is read by the marks.
  const fallback = ordered.some(lines.isTaughtHeader) ? null : (reading.columns ?? null);
  const state: ReadingState = {
    transactions: [],
    lines,
    fallback,
    columns: fallback,
    // A bank's own columns go on after a balance summary; a marked table ends there.
    afterSummary: reading.taught ? null : fallback,
    current: null,
    lastRow: null,
    sections: [],
    sectionRead: 0,
    layout: { headers: [], sections: [] },
    rule: reading.rows ?? 'dated',
  };
  const dateWords = (row: PdfTextRow) =>
    leadingDate([...row.items].sort((a, b) => a.x - b.x))?.used ?? 0;
  const isHeading = (row: PdfTextRow) =>
    Boolean(readHeader(row) || lines.readSection(row) || readAccountHeading(row.text));
  for (const printed of attachLeadInLines(groupWrappedLines(ordered), dateWords, isHeading)) {
    readRow(state, printed);
  }
  return {
    transactions: readBareAmountsAsDebits(state.transactions),
    sections: state.sections,
    layout: state.layout,
  };
}

interface ReadingState {
  transactions: LayoutTransaction[];
  lines: TableLines;
  /** The skipped table being passed over; its own header, once it came, is behind. */
  skipped?: SkippedTable;
  /** The columns read after such a summary, until the next header. */
  afterSummary: LayoutColumn[] | null;
  /** The taught columns, for rows under no header. */
  fallback: LayoutColumn[] | null;
  columns: LayoutColumn[] | null;
  /** The transaction the next lines may still add text to. */
  current: LayoutTransaction | null;
  /** The last line that belonged to `current`. */
  lastRow: PdfTextRow | null;
  /** A dated line without money, waiting for the line under it to bring the amounts. */
  pending?: PdfTextRow[];
  account?: LayoutTransaction['account'];
  /** The deposits or withdrawals heading the rows sit under, up to its totals line. */
  section?: LayoutSection;
  /** What the rows of `section` add up to so far, and the sections closed by a total. */
  sectionRead: number;
  sections: SectionTotal[];
  layout: { headers: LayoutColumn[][]; sections: SectionSign[] };
  rule: RowRule;
  /** The last date printed in the table, for `money` rows printed without one. */
  lastDate?: RowDate;
  /** The date of a balance line right above, for the day's rows under it. */
  balanceDate?: RowDate;
  /** The text waiting for its sum, under the `above` rule. */
  above?: TextAbove;
}

function readRow(state: ReadingState, lines: PdfTextRow[]) {
  const [row] = lines;
  if (
    lines.length > 1 &&
    lines.some(
      line =>
        state.lines.readHeader(line) ||
        state.lines.isSummary(line) ||
        state.lines.skippedTableAt(line) ||
        accountHeadingAt(line, null),
    )
  ) {
    // A heading is never part of a wrapped cell: read each line on its own.
    for (const line of lines) {
      readRow(state, [line]);
    }
    return;
  }
  const over = passesOver(state.lines, state.skipped, row);
  state.skipped = over.skipped;
  if (over.passed) {
    state.current = null;
    state.pending = undefined;
    return;
  }
  // An account heading or a table header starts a new table.
  const heading = accountHeadingAt(row, state.current ? state.lastRow : null);
  const header = heading ? null : state.lines.readHeader(row);
  // "Deposits & Other Credits  Account # 123456789" heads a section of that account.
  const section = header ? null : state.lines.readSection(row);
  if (section) {
    state.account = heading ?? state.account;
    // A section's own header row, if it prints one, follows its heading.
    // "Withdrawals (continued)" on the next page goes on adding to the same total.
    state.sectionRead = state.section?.sign === section ? state.sectionRead : 0;
    state.section = { sign: section };
    state.layout.sections.push(section);
    // A section under the transactions table's own header ("Other Withdrawals & Debits" after
    // "Date Amount Description") reads against it; any other table's header is left behind.
    state.columns = state.columns?.some(column => column.role === 'description')
      ? state.columns
      : state.fallback;
    state.current = null;
    return;
  }
  if (state.lines.isSummary(row)) {
    // A daily balance summary: its lines are balances, and the table above is over.
    state.columns = state.afterSummary;
    state.section = undefined;
    state.current = null;
    return;
  }
  if (heading || header) {
    state.account = heading ?? state.account;
    state.columns = header ?? state.columns;
    if (header) {
      state.layout.headers.push(header);
      // A table with columns for money in and out is signed by them, not by a section above.
      const roles = header.map(column => column.role);
      state.section =
        roles.includes('debit') && roles.includes('credit') ? undefined : state.section;
    }
    state.current = null;
    return;
  }
  const columns = state.columns ?? (state.section ? sectionColumns(state.section, lines) : null);
  if (!columns) {
    return;
  }

  const read = lines.map(line => readTableRow(line, columns));
  if (read.filter(line => line.date && line.laidOut.amounts.length > 0).length > 1) {
    // Lines set closer than a wrapped cell's gap, each with its own date and
    // amount, are rows of their own: a cell has one of each.
    for (const line of lines) {
      readRow(state, [line]);
    }
    return;
  }
  if (lines.some(line => neverWentThrough(line, columns))) {
    state.current = null;
    return;
  }
  const date = read.find(line => line.date)?.date ?? null;
  const laidOut = mergeLaidOut(read.map(line => line.laidOut));
  // A date printed on a line without its money still dates the lines under it.
  state.lastDate = date ?? state.lastDate;
  if (state.rule === 'above' && !state.section) {
    const { above, opened } = readTextAbove(state.above, lines, laidOut, state.lastDate);
    state.above = above;
    if (opened) {
      state.transactions.push({
        ...opened,
        account: state.account,
        at: { page: row.page, y: row.y },
      });
    }
    return;
  }
  const pending = state.pending;
  state.pending = undefined;
  if (date && laidOut.amounts.length === 0) {
    // "12 FEB ANZ ATM" over "GRIFFITH BRANCH 500.00 12,339.24": the date heads the row.
    state.pending = lines;
    state.current = null;
    return;
  }
  if (
    !date &&
    laidOut.amounts.length > 0 &&
    pending &&
    isNextLine(lines[0], pending.at(-1) ?? null)
  ) {
    readRow(state, [...pending, ...lines]);
    return;
  }
  // In a section an undated line with money is its total (below), never a row.
  // Under a balance line the day's rows print their running balance; a note ("Pending 30.00") none.
  const above = state.current
    ? { parts: state.current.date, text: state.current.dateText }
    : laidOut.amounts.some(cell => cell.role === 'balance')
      ? state.balanceDate
      : undefined;
  state.balanceDate = undefined;
  const sameDay =
    date || state.section || state.rule === 'strict'
      ? null
      : state.rule === 'money'
        ? sameDayDate(state.lastDate, laidOut, true)
        : sameDayDate(above, laidOut, isNextLine(row, state.lastRow));
  const rowDate = date ?? sameDay;
  const dated = rowDate && laidOut.amounts.length > 0 ? openTransaction(rowDate, laidOut) : null;
  if (dated && lines.length > 1) {
    // A row of several lines: only the dated line's own words are its first line.
    dated.firstLine = (read.find(line => line.date)?.laidOut.text.description ?? []).join(' ');
  }
  const opened = dated && state.section ? signBySection(dated, state.section.sign) : dated;
  const continues = read.every(
    (line, index) =>
      continuesTransaction(
        lines[index],
        line.laidOut,
        index === 0 ? state.lastRow : lines[index - 1],
        state.current?.balance,
      ) && alignsWithSectionText(state.section, lines[index]),
  );
  if (opened && (isBalanceLine(opened) || isBalanceLabel(opened.description))) {
    // "01/06/2023 Beginning Balance $4,082.88": the balance, not a movement;
    // the day's rows may follow it without a date of their own.
    state.current = null;
    state.balanceDate = laidOut.amounts.every(cell => cell.role === 'balance')
      ? (rowDate ?? undefined)
      : undefined;
    state.lastRow = lines[lines.length - 1];
  } else if (opened) {
    state.current = { ...opened, account: state.account, at: { page: row.page, y: row.y } };
    state.transactions.push(state.current);
    state.sectionRead += Math.abs((opened.credit ?? 0) - (opened.debit ?? 0));
    state.lastRow = lines[lines.length - 1];
  } else if (state.current && !date && continues) {
    appendText(state.current, laidOut);
    state.lastRow = lines[lines.length - 1];
  } else {
    // A totals line, a footer or a gap: whatever follows is not this row's text.
    // Money on an undated line is the section's total, which closes it.
    if (state.section && !date && laidOut.amounts.length > 0) {
      state.sections.push(...sectionTotal(state.section, laidOut.amounts, state.sectionRead));
      // A marked table's side holds to its next title: a subtotal leaves it open.
      state.section = state.lines.keepsSections ? state.section : undefined;
      state.sectionRead = 0;
    }
    state.current = null;
  }
}
