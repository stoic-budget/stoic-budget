import type { PdfTextItem, PdfTextRow } from '../../../common/utils/pdf-parser.util';
import { headingWord } from './pdf-layout-columns.helper';

/** Two words further apart than this many letters are two headings. */
const HEADING_GAP_LETTERS = 2.5;
/** A pair of headings printed this many times over makes a grid. */
const GRID_REPEATS = 3;

/** The line's headings, words of one heading joined ("Ending Balance"). */
function headingCells(items: PdfTextItem[]): string[] {
  const cells: string[] = [];
  items.forEach((item, index) => {
    const before = items[index - 1];
    const letter = before
      ? (before.width + item.width) / Math.max(1, before.text.length + item.text.length)
      : 0;
    if (before && item.x - (before.x + before.width) <= HEADING_GAP_LETTERS * letter) {
      cells[cells.length - 1] += ` ${headingWord(item)}`;
    } else {
      cells.push(headingWord(item));
    }
  });
  return cells;
}

/**
 * The header of a grid that lists one figure per date, three pairs or more to
 * a line ("Date Balance Date Balance Date Balance"): end-of-day balances or a
 * summary of rows printed already. The pair repeating tells it, in any
 * language; a word after the pairs ("Current Balance = 1.00") does not matter.
 */
export function isDateFigureGrid(row: PdfTextRow): boolean {
  const cells = headingCells([...row.items].sort((a, b) => a.x - b.x));
  const [first, second] = cells;
  const pairs = cells.slice(0, GRID_REPEATS * 2);
  return (
    pairs.length === GRID_REPEATS * 2 &&
    first !== second &&
    pairs.every(
      (cell, index) => /\p{L}/u.test(cell) && !/\d/.test(cell) && cell === pairs[index % 2],
    )
  );
}
