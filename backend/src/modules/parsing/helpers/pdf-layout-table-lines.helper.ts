import type { PdfTextRow } from '../../../common/utils/pdf-parser.util';
import { taughtSectionAt } from './layout-template-sections.helper';
import { skippedTableAt } from './layout-template-skip.helper';
import type { ColumnRole, LayoutColumn } from './pdf-layout-columns.helper';
import { isBalanceTableHeader, readHeaderRow } from './pdf-layout-header-row.helper';
import {
  isDailyBalanceHeading,
  readSectionHeading,
  type SectionSign,
} from './pdf-layout-sections.helper';
import { isDateFigureGrid } from './pdf-layout-summary-grid.helper';
import type { LayoutReading } from './pdf-layout-table.helper';
import { taughtTableReader } from './pdf-layout-taught-table.helper';

/** What a line is to the table being read, under one reading of the statement. */
export interface TableLines {
  /** The columns the line heads; null for any other line. */
  readHeader: (row: PdfTextRow) => LayoutColumn[] | null;
  /** The header the user marked. */
  isTaughtHeader: (row: PdfTextRow) => boolean;
  /** Heads a table by itself: never the half of a header printed on two lines. */
  isWhole: (row: PdfTextRow) => boolean;
  /** Heads a summary, whose lines are no transactions: the table above ends there. */
  isSummary: (row: PdfTextRow) => boolean;
  /** The side of the money listed under the line, a section's heading. */
  readSection: (row: PdfTextRow) => SectionSign | null;
  /** The sections are the user's own, by their titles: one lasts to the next. */
  keepsSections: boolean;
  /** The table the user skipped whole that the line opens, if any. */
  skippedTableAt: (row: PdfTextRow) => { headed: boolean } | undefined;
}

/** The columns a row of the marked table cannot do without. */
const TOLD_BY: ColumnRole[] = ['date', 'description', 'debit', 'credit', 'amount'];

export function tableLines(reading: LayoutReading): TableLines {
  const taught = taughtTableReader(reading.taught);
  const marked = TOLD_BY.filter(role => reading.taught?.columns.some(c => c.role === role));
  const isTaughtHeader = (row: PdfTextRow) => taught(row, null) !== null;
  // The marks say which table is read. A header the built-in headings know is that
  // table's too when it has all its columns; else it heads another one.
  const known = (row: PdfTextRow) => readHeaderRow(row, reading.headings);
  const hasMarkedColumns = (columns: LayoutColumn[] | null) =>
    marked.every(role => columns?.some(column => column.role === role));
  const isAnother = (row: PdfTextRow) => {
    // By the built-in headings alone: two of the taught words are no sign of another table.
    const columns = reading.onlyTaught ? readHeaderRow(row) : null;
    return columns !== null && !hasMarkedColumns(columns);
  };
  const hasHeader = (reading.taught?.header.length ?? 0) > 0;
  return {
    readHeader: row => {
      if (isDateFigureGrid(row)) {
        return null;
      }
      const columns = known(row);
      const own = taught(row, columns);
      if (own || !reading.onlyTaught) {
        return own ?? columns;
      }
      return hasHeader && columns && hasMarkedColumns(columns)
        ? columns
        : readHeaderRow(row, reading.headings, true);
    },
    isTaughtHeader,
    isWhole: row => isTaughtHeader(row) || isDateFigureGrid(row),
    isSummary: row =>
      !isTaughtHeader(row) &&
      (isBalanceTableHeader(row, reading.headings) ||
        isDailyBalanceHeading(row) ||
        isDateFigureGrid(row) ||
        (hasHeader && isAnother(row))),
    readSection: row => taughtSectionAt(row, reading.sections) ?? readSectionHeading(row),
    keepsSections: Boolean(reading.sections),
    skippedTableAt: row => skippedTableAt(row, reading.skipTables ?? []),
  };
}

/** A skipped table being passed over: its page, and whether its own header is still to come. */
export interface SkippedTable {
  page: number;
  headed: boolean;
}

/**
 * Whether the line belongs to a table the user skipped whole: from its title,
 * past a header of its own like the marked table's, to the next header or the
 * end of the page, where the marked table may go on under no header.
 */
export function passesOver(
  lines: TableLines,
  skipped: SkippedTable | undefined,
  row: PdfTextRow,
): { passed: boolean; skipped?: SkippedTable } {
  const opened = lines.skippedTableAt(row);
  if (opened) {
    return { passed: true, skipped: { page: row.page, headed: opened.headed } };
  }
  if (!skipped || row.page !== skipped.page) {
    return { passed: false };
  }
  if (lines.readHeader(row)) {
    return skipped.headed
      ? { passed: true, skipped: { ...skipped, headed: false } }
      : { passed: false };
  }
  return { passed: true, skipped };
}
