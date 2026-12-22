import type { PdfTextItem, PdfTextRow } from '../../../common/utils/pdf-parser.util';
import { inBand, right, type TeachRegion } from './layout-template-regions.helper';
import { opensDate } from './layout-template-rows.helper';
import { type ColumnRole, headingWord } from './pdf-layout-columns.helper';
import { sidesBySide } from './pdf-layout-header-row.helper';
import { HEADINGS } from './pdf-layout-headings.helper';
import { parseStatementAmount } from './statement-amount.helper';

/**
 * The headings of a taught layout. A heading is printed words, so each one
 * goes whole to one column: areas drawn by hand overlap their neighbours, and
 * a column that took every word it touched stored "date description" or
 * "out money in", which matches no table.
 */

const KNOWN_PHRASES = new Set(Object.values(HEADINGS).flat());

/** Widest gap inside a known heading, and inside an unknown one, in type heights. */
const KNOWN_GAP = 1.2;
const UNKNOWN_GAP = 0.6;

const close = (words: PdfTextItem[], gap: number) =>
  words.every((word, at) => at === 0 || word.x - right(words[at - 1]) <= gap * word.height);

/** How many words the longest known heading starting at `from` takes; 0 without one. */
function knownLength(words: PdfTextItem[], from: number): number {
  for (let length = words.length - from; length > 0; length -= 1) {
    const slice = words.slice(from, from + length);
    const phrase = slice.map(headingWord).filter(Boolean).join(' ');
    if (KNOWN_PHRASES.has(phrase) && close(slice, KNOWN_GAP) && !sidesBySide(slice)) {
      return length;
    }
  }
  return 0;
}

/** A line's plain words as headings: the known ones, and the rest by their gaps. */
function phrasesOf(line: PdfTextRow): PdfTextItem[][] {
  const words = line.items.filter(item => headingWord(item)).sort((a, b) => a.x - b.x);
  const phrases: PdfTextItem[][] = [];
  let open: PdfTextItem[] | null = null;
  for (let at = 0; at < words.length; ) {
    const known = knownLength(words, at);
    const word = words[at];
    if (known > 0) {
      phrases.push(words.slice(at, at + known));
      open = null;
    } else if (/\d/.test(word.text)) {
      open = null;
    } else if (open && close([open[open.length - 1], word], UNKNOWN_GAP)) {
      open.push(word);
    } else {
      open = [word];
      phrases.push(open);
    }
    at += known || 1;
  }
  return phrases;
}

const span = (phrase: PdfTextItem[]) => [phrase[0].x, right(phrase[phrase.length - 1])];

/** Of the areas the phrase stands over, the one it covers most; level ones by the nearer edge. */
function mostCovered(phrase: PdfTextItem[], columns: readonly TeachRegion[], share: number) {
  const [x0, x1] = span(phrase);
  const overlap = (area: TeachRegion) => Math.min(x1, area.x1) - Math.max(x0, area.x0);
  // A heading sits flush with its column: text on the left edge, money on the right.
  const offEdge = (area: TeachRegion) => Math.min(Math.abs(area.x0 - x0), Math.abs(area.x1 - x1));
  return columns
    .filter(area => overlap(area) > Math.min(x1 - x0, area.x1 - area.x0) * share)
    .sort((a, b) => overlap(b) - overlap(a) || offEdge(a) - offEdge(b))[0];
}

/**
 * Each column's heading: the header's phrases that stand over it, line by line.
 * A phrase goes where it covers a third of itself (or of a narrower area), so
 * an area that only brushes its neighbour's heading takes none of it. A column
 * left with none takes a spare phrase it touches: a heading printed beside its
 * figures.
 */
function headingWords(
  header: PdfTextRow[],
  columns: readonly TeachRegion[],
): Map<ColumnRole, PdfTextItem[]> {
  const phrases = header.flatMap(phrasesOf);
  const taken = phrases.map(phrase => mostCovered(phrase, columns, 1 / 3)?.tag);
  const bare = columns.filter(area => !taken.includes(area.tag));
  const found = new Map<ColumnRole, PdfTextItem[]>();
  phrases.forEach((phrase, at) => {
    const role = (taken[at] ?? mostCovered(phrase, bare, 0)?.tag) as ColumnRole | undefined;
    if (role) {
      found.set(role, [...(found.get(role) ?? []), ...phrase]);
    }
  });
  return found;
}

const phraseOf = (words: PdfTextItem[]) => words.map(headingWord).join(' ');

/** What each column's heading says. */
export function headingsByRole(
  header: PdfTextRow[],
  columns: readonly TeachRegion[],
): Map<ColumnRole, string> {
  return new Map(
    [...headingWords(header, columns)].map(([role, words]) => [role, phraseOf(words)]),
  );
}

/** Where each column's heading starts, left to right. */
export function headerPlaces(header: PdfTextRow[], columns: readonly TeachRegion[]) {
  return [...headingWords(header, columns).values()]
    .map(words => ({ phrase: phraseOf(words), x0: words[0].x }))
    .sort((a, b) => a.x0 - b.x0);
}

/** A line that prints a date ("Payment Due Date: 30SEP2026") or a sum is never a header. */
function isRow(row: PdfTextRow): boolean {
  const words = [...row.items].sort((a, b) => a.x - b.x);
  return words.some((word, at) => opensDate(words, at) || parseStatementAmount(word.text) !== null);
}

/**
 * The header's lines: the nearest line above the first transaction row with
 * headings for at least two of the marked columns ("Tran Date  Particulars
 * Debit" above "28-08-2023 …"). A marked header is taken when it holds that
 * line (a heading printed on two lines), or when there is none; a bank's name
 * or a title marked as the header is not.
 */
export function headerLines(
  rows: PdfTextRow[],
  regions: readonly TeachRegion[],
  columns: readonly TeachRegion[],
): PdfTextRow[] {
  // A bare number over a column makes it a line of the table ("On 01 Sep" under
  // a payment); a heading may hold a digit ("Fee1").
  const overColumns = (row: PdfTextRow) =>
    headingsByRole([row], columns).size >= 2 &&
    !columns.some(area => inBand(row, area).some(word => /^[\d.,:/-]+$/.test(word.text)));
  const header = regions.find(region => region.tag === 'header');
  const marked = header
    ? rows.filter(
        row =>
          row.page === header.page && row.y + 1 >= header.y0 && row.y <= header.y1 && !isRow(row),
      )
    : [];
  const dated = firstDatedRow(rows, regions);
  const line = dated && headingLineAbove(rows, dated, row => !isRow(row) && overColumns(row));
  if (line) {
    // A header area drawn down into the table takes in no line of it.
    return marked.includes(line)
      ? marked.filter(row => row.page !== dated.page || row.y < dated.y)
      : [line];
  }
  return marked.some(overColumns) ? marked : [];
}

/** The first row the date area holds a figure of. */
function firstDatedRow(rows: PdfTextRow[], regions: readonly TeachRegion[]) {
  const date = regions.find(region => region.tag === 'date');
  return (
    date &&
    rows
      .filter(row => row.page === date.page)
      .sort((a, b) => a.y - b.y)
      .find(
        row =>
          row.y + 1 >= date.y0 &&
          row.y <= date.y1 &&
          inBand(row, date).some(word => /\d/.test(word.text)),
      )
  );
}

/** The nearest heading line above that row. */
function headingLineAbove(
  rows: PdfTextRow[],
  dated: PdfTextRow,
  isHeader: (row: PdfTextRow) => boolean,
): PdfTextRow | undefined {
  return rows
    .filter(row => row.page === dated.page && row.y < dated.y)
    .sort((a, b) => b.y - a.y)
    .find(isHeader);
}
