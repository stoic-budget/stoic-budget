import type { PdfTextItem, PdfTextRow } from '../../../common/utils/pdf-parser.util';

/** The areas a user marks on a statement, and the words each holds. */

export const COLUMN_TAGS = [
  'date',
  'description',
  'counterparty',
  'debit',
  'credit',
  'amount',
  'balance',
] as const;
export const TEACH_TAGS = [
  ...COLUMN_TAGS,
  'header',
  'skip',
  'openingBalance',
  'closingBalance',
  'bankName',
] as const;
export type TeachTag = (typeof TEACH_TAGS)[number];
export type ColumnTag = (typeof COLUMN_TAGS)[number];

/** An area the user marked, in the words' coordinates: points from the page's top left. */
export interface TeachRegion {
  tag: TeachTag;
  page: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const isColumnTag = (tag: TeachTag): tag is ColumnTag =>
  (COLUMN_TAGS as readonly TeachTag[]).includes(tag);
export const hasDigit = (text: string) => /\d/.test(text);
export const right = (item: PdfTextItem) => item.x + item.width;

/** Words whose middle lies inside the area. */
export function wordsIn(rows: PdfTextRow[], region: TeachRegion): PdfTextItem[] {
  return rows
    .filter(row => row.page === region.page)
    .flatMap(row => row.items)
    .filter(item => {
      const x = item.x + item.width / 2;
      const y = item.y + item.height / 2;
      return x >= region.x0 && x <= region.x1 && y >= region.y0 && y <= region.y1;
    });
}

/** Words of a line that sit over the column's span, left to right. */
export function inBand(row: PdfTextRow, region: TeachRegion): PdfTextItem[] {
  return row.items
    .filter(item => right(item) > region.x0 && item.x < region.x1)
    .sort((a, b) => a.x - b.x);
}
