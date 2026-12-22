import type { PdfTextRow } from '../../../common/utils/pdf-parser.util';
import { inBand, isColumnTag, type TeachRegion } from './layout-template-regions.helper';
import { runsThrough } from './layout-template-rows.helper';
import { titleOf } from './layout-template-skip.helper';
import type { SectionSign } from './pdf-layout-sections.helper';
import { parseStatementAmount } from './statement-amount.helper';

/** The title of a table that lists money of one side. */
export interface TaughtSection {
  title: string;
  sign: SectionSign;
  /** Where the title starts: a row's wrapped text with the same words stands elsewhere. */
  x0: number;
}

/** A title stands where it was taught, the page moved along, within this many points. */
const TITLE_SHIFT = 30;

/** A table's title stands no further above its first row than this, in points. */
const TITLE_REACH = 80;
const MIN_TITLE_LENGTH = 3;

type Dated = (row: PdfTextRow) => boolean;

const sided = (regions: readonly TeachRegion[], tag: SectionSign) =>
  regions.filter(region => region.tag === tag);

/** Whether money out and money in are marked over one column, in one table or in two. */
export function isOneColumn(regions: readonly TeachRegion[]): boolean {
  const overlap = (a: TeachRegion, b: TeachRegion) =>
    Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.5 * Math.min(a.x1 - a.x0, b.x1 - b.x0);
  return sided(regions, 'debit').some(debit =>
    sided(regions, 'credit').some(credit => overlap(debit, credit)),
  );
}

/** Words this far apart, in type heights, stand in two columns: a header's, not one title. */
const COLUMN_GAP = 1.5;

/** A line with words in two columns or more, set apart: a header. It prints no sum. */
function isHeaderOf(row: PdfTextRow, columns: readonly TeachRegion[]): boolean {
  if (row.items.some(item => parseStatementAmount(item.text) !== null)) {
    return false;
  }
  const words = [...row.items].sort((a, b) => a.x - b.x);
  const apart = words.some(
    (word, at) =>
      at > 0 && word.x - (words[at - 1].x + words[at - 1].width) > COLUMN_GAP * word.height,
  );
  return apart && columns.filter(column => inBand(row, column).length > 0).length >= 2;
}

/** Whether a header stands between money out and money in: two tables, not one. */
export function inTwoTables(rows: PdfTextRow[], regions: readonly TeachRegion[]): boolean {
  const columns = regions.filter(region => isColumnTag(region.tag));
  return sided(regions, 'debit').some(debit =>
    sided(regions, 'credit').some(credit => {
      const [upper, lower] = debit.y0 < credit.y0 ? [debit, credit] : [credit, debit];
      return rows.some(
        row =>
          row.page === upper.page &&
          upper.page === lower.page &&
          row.y > upper.y1 &&
          row.y < lower.y0 &&
          isHeaderOf(row, columns),
      );
    }),
  );
}

/**
 * The nearest line of words over the area's first row that is not the header's.
 * A line right over the rows, with no header between, is a title only when it
 * starts left of the text: else it is a payment's own, wrapped above its date.
 */
function titleOver(
  rows: PdfTextRow[],
  area: TeachRegion,
  columns: readonly TeachRegion[],
  dated: Dated,
): { title: string; x0: number } | undefined {
  const page = rows.filter(row => row.page === area.page).sort((a, b) => a.y - b.y);
  const first = page.findIndex(row => runsThrough(row, area) && dated(row));
  const textX = Math.min(...columns.filter(c => c.tag === 'description').map(c => c.x0));
  let underHeader = false;
  for (const row of page.slice(0, Math.max(0, first)).reverse()) {
    const words = row.items.filter(item => parseStatementAmount(item.text) === null);
    if (words.length === 0) {
      // A sum alone: a skewed scan prints it above its row.
      continue;
    }
    // A title may print its table's total beside it ("Expenses 19.50").
    if (dated(row) || page[first].y - row.y > TITLE_REACH) {
      return undefined;
    }
    const x0 = Math.min(...words.map(item => item.x));
    if (isHeaderOf(row, columns)) {
      underHeader = true;
    } else if (titleOf(words).length >= MIN_TITLE_LENGTH) {
      return underHeader || x0 < textX ? { title: titleOf(words), x0 } : undefined;
    }
  }
  return undefined;
}

/**
 * Money out and money in marked over one column in two tables: the statement
 * lists them apart under one unsigned column each, and the titles over the
 * tables tell the sides. Undefined when the marks sit side by side, or when
 * no two titles are found to tell them by.
 */
export function taughtSections(
  rows: PdfTextRow[],
  regions: readonly TeachRegion[],
  dated: Dated,
): TaughtSection[] | undefined {
  const columns = regions.filter(region => isColumnTag(region.tag));
  if (!isOneColumn(regions)) {
    return undefined;
  }
  const found = [...sided(regions, 'credit'), ...sided(regions, 'debit')].flatMap(area => {
    const title = titleOver(rows, area, columns, dated);
    return title ? [{ ...title, sign: area.tag as SectionSign }] : [];
  });
  const signOf = new Map(found.map(section => [section.title, section.sign]));
  const isTold = found.every(section => signOf.get(section.title) === section.sign);
  const unique = found.filter(
    (section, at) => found.findIndex(other => other.title === section.title) === at,
  );
  return isTold && new Set(signOf.values()).size === 2
    ? unique.map(({ title, sign, x0 }) => ({ title, sign, x0 }))
    : undefined;
}

/** The side of the table a line titles, alone or carried on ("… (continued)"). */
export function taughtSectionAt(
  row: PdfTextRow,
  sections: readonly TaughtSection[] = [],
): SectionSign | null {
  if (sections.length === 0) {
    return null;
  }
  const words = row.items.filter(item => parseStatementAmount(item.text) === null);
  const title = titleOf(words);
  const x0 = Math.min(...words.map(item => item.x));
  const found = sections.find(
    section =>
      (title === section.title || title.startsWith(`${section.title} (`)) &&
      Math.abs(x0 - section.x0) <= TITLE_SHIFT,
  );
  return found?.sign ?? null;
}
