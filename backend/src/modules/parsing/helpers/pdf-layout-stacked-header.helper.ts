import type { PdfTextItem, PdfTextRow } from '../../../common/utils/pdf-parser.util';
import type { LayoutColumn } from './pdf-layout-columns.helper';
import { isBalanceTableHeader, readHeaderRow } from './pdf-layout-header-row.helper';
import { rowHeight } from './pdf-layout-wrapped.helper';

/**
 * A header whose headings wrap onto a second line ("Money out of" over "your
 * account ($)", with "Date" and "Balance ($)" on the lower line only) reads as
 * a header only with both lines put together column by column.
 */

/** The two lines of one header sit closer than this many line heights. */
const STACKED_LINE_GAP = 1.6;
/** Words of one heading sit closer than this, in points; columns sit further apart. */
const HEADING_WORD_GAP = 8;

/** Both lines as one, each heading's words joined top line first. */
function stackLines(top: PdfTextRow, bottom: PdfTextRow): PdfTextRow {
  const words = [
    ...top.items.map(item => ({ item, line: 0 })),
    ...bottom.items.map(item => ({ item, line: 1 })),
  ].sort((a, b) => a.item.x - b.item.x);
  const cells: { words: typeof words; x1: number }[] = [];
  for (const word of words) {
    const cell = cells[cells.length - 1];
    if (cell && word.item.x <= cell.x1 + HEADING_WORD_GAP) {
      cell.words.push(word);
      cell.x1 = Math.max(cell.x1, word.item.x + word.item.width);
    } else {
      cells.push({ words: [word], x1: word.item.x + word.item.width });
    }
  }
  const items: PdfTextItem[] = cells.map(cell => {
    const x = cell.words[0].item.x;
    const text = [...cell.words]
      .sort((a, b) => a.line - b.line || a.item.x - b.item.x)
      .map(word => word.item.text)
      .join(' ');
    return { ...cell.words[0].item, text, x, width: cell.x1 - x };
  });
  return { ...top, text: items.map(item => item.text).join(' '), items };
}

/** The two lines as one when they sit close enough to be one header's; null otherwise. */
export function stackedPair(top: PdfTextRow, bottom: PdfTextRow | undefined): PdfTextRow | null {
  const close = bottom?.page === top.page && bottom.y - top.y <= STACKED_LINE_GAP * rowHeight(top);
  return close && bottom ? stackLines(top, bottom) : null;
}

const hasAmount = (columns: LayoutColumn[] | null) =>
  Boolean(columns?.some(c => c.role === 'amount'));
const hasBalance = (columns: LayoutColumn[] | null) =>
  Boolean(columns?.some(c => c.role === 'balance'));
const dateCount = (columns: LayoutColumn[] | null) =>
  columns?.filter(c => c.role === 'date').length ?? 0;

/**
 * Rows in page order, with every two-line header made one row. A line that
 * heads the table by itself (`isWhole`: the header a user taught) stays as it is.
 */
export function joinStackedHeaders(
  rows: PdfTextRow[],
  readHeader: (row: PdfTextRow) => LayoutColumn[] | null = readHeaderRow,
  isWhole: (row: PdfTextRow) => boolean = () => false,
): PdfTextRow[] {
  const joined: PdfTextRow[] = [];
  for (let index = 0; index < rows.length; index += 1) {
    const [top, bottom] = [rows[index], rows[index + 1]];
    if (isWhole(top) || (bottom && isWhole(bottom))) {
      joined.push(top);
      continue;
    }
    const close =
      bottom?.page === top.page && bottom.y - top.y <= STACKED_LINE_GAP * rowHeight(top);
    const topColumns = readHeader(top);
    const stacked = close ? stackLines(top, bottom) : null;
    const columns = stacked ? readHeader(stacked) : null;
    // A header that reads on its top line alone still takes the lower line when
    // that makes one signed column of "Deposits" over "Withdrawals".
    // Or that gives a date its own heading: "Transaction" over "Date" beside "Posting Date".
    // Or the balance its heading: "Účetní" over "zůstatek" (mBank).
    const joinsMore =
      (hasAmount(columns) && !hasAmount(topColumns)) ||
      dateCount(columns) > dateCount(topColumns) ||
      (hasBalance(columns) && !hasBalance(topColumns));
    const bottomColumns = close ? readHeader(bottom) : null;
    // Never at the cost of a column the lower line reads alone: "þ" glued onto
    // "Crédit" above it would lose the credit column.
    const keepsBottom = (bottomColumns ?? []).every(column =>
      columns?.some(joinedColumn => joinedColumn.role === column.role),
    );
    // Nor over a summary's header ("DATE AMOUNT DATE AMOUNT…" under its heading).
    if (
      stacked &&
      columns &&
      keepsBottom &&
      !isBalanceTableHeader(bottom) &&
      (!topColumns || joinsMore) &&
      columns.length > (bottomColumns?.length ?? 0)
    ) {
      joined.push(stacked);
      index += 1;
    } else {
      joined.push(top);
    }
  }
  return joined;
}
