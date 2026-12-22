import type { PdfTextItem, PdfTextRow } from '../../../common/utils/pdf-parser.util';
import { inBand, right, type TeachRegion } from './layout-template-regions.helper';
import type { LayoutColumn } from './pdf-layout-columns.helper';
import { parseStatementAmount } from './statement-amount.helper';

/** The columns a user leaves unmarked on the rows, so their words are not read into a marked one. */

/** The column of a row's number or code left of the marked date ("S1001  01-02-2025"), if any. */
export function leadColumn(dated: PdfTextRow[], regions: readonly TeachRegion[]): LayoutColumn[] {
  const date = regions.find(region => region.tag === 'date');
  const leads = dated.flatMap(row =>
    row.items.filter(item => date && row.page === date.page && right(item) <= date.x0),
  );
  const text = regions.find(region => region.tag === 'description');
  return date && text && leads.length > 0 && regions.every(region => region.x0 >= date.x0)
    ? [{ role: 'other', x0: Math.min(...leads.map(item => item.x)), x1: date.x0 - 1 }]
    : [];
}

/** Right edges this close, in points, are one column's. */
const SAME_EDGE = 8;

/**
 * Money columns right of the text that no area holds (a fee beside the
 * amount): near enough to a marked one, their figures would pass for its own.
 * A figure on one row of several is a stray, no column.
 */
export function unmarkedMoney(
  dated: PdfTextRow[],
  regions: readonly TeachRegion[],
): LayoutColumn[] {
  const text = regions.find(region => region.tag === 'description');
  // Only a page with every marked money column on it shows what is left unmarked.
  const money = regions.filter(region =>
    ['debit', 'credit', 'amount', 'balance'].includes(region.tag),
  );
  const tags = new Set(money.map(region => region.tag));
  const isWhole = (page: number) =>
    [...tags].every(tag => money.some(region => region.tag === tag && region.page === page));
  if (![...tags].some(tag => tag !== 'balance')) {
    return [];
  }
  const rows = dated.filter(row => isWhole(row.page));
  const isLoose = (row: PdfTextRow, item: PdfTextItem) =>
    text !== undefined &&
    item.x >= text.x1 &&
    parseStatementAmount(item.text) !== null &&
    !regions.some(region => inBand(row, region).includes(item));
  const loose = rows.flatMap(row => row.items.filter(item => isLoose(row, item)));
  const columns: { x0: number; x1: number; count: number }[] = [];
  for (const item of loose) {
    const column = columns.find(known => Math.abs(known.x1 - right(item)) <= SAME_EDGE);
    if (column) {
      column.x0 = Math.min(column.x0, item.x);
      column.count += 1;
    } else {
      columns.push({ x0: item.x, x1: right(item), count: 1 });
    }
  }
  return columns
    .filter(column => column.count >= Math.min(2, rows.length))
    .map(({ x0, x1 }) => ({ role: 'fee' as const, x0, x1 }));
}
