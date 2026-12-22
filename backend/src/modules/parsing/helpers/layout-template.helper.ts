import { createHash } from 'crypto';
import type { PdfTextItem, PdfTextRow } from '../../../common/utils/pdf-parser.util';
import { type LayoutPrint, layoutPrint } from './layout-print.helper';
import { headerLines, headerPlaces, headingsByRole } from './layout-template-headings.helper';
import {
  type ColumnTag,
  hasDigit,
  inBand,
  isColumnTag,
  right,
  type TeachRegion,
  type TeachTag,
  wordsIn,
} from './layout-template-regions.helper';
import { datedRow, runsThrough, undatedRow } from './layout-template-rows.helper';
import {
  inTwoTables,
  isOneColumn,
  type TaughtSection,
  taughtSections,
} from './layout-template-sections.helper';
import { plainWords, type SkippedLines, skippedLines } from './layout-template-skip.helper';
import { leadColumn, unmarkedMoney } from './layout-template-unmarked.helper';
import type { ColumnRole, LayoutColumn } from './pdf-layout-columns.helper';
import type { LayoutReading } from './pdf-layout-table.helper';
import { taughtTableReader } from './pdf-layout-taught-table.helper';
import { findStatementAmounts, parseWholeAmount } from './statement-amount.helper';
import { foldText } from './statement-date.helper';

/**
 * A layout a user taught by marking areas of a statement the parser could not
 * read: which column holds what, the header line, lines to skip and where the
 * balances are printed. Only the statement's printed words for headings and
 * labels are kept, and where its columns sit: never a figure, a name or a
 * description from the rows.
 */

export { TEACH_TAGS, type TeachRegion } from './layout-template-regions.helper';

export interface LayoutTemplate {
  /** Header phrases, folded as the header reader folds them, and the column each heads. */
  headings: { phrase: string; role: ColumnRole }[];
  /** Where each heading starts on the header line, left to right: the same phrase twice is two columns. */
  header?: { phrase: string; x0: number }[];
  /** Where each marked column sits. */
  columns: { role: ColumnRole; x0: number; x1: number; whole?: boolean }[];
  /** Words of lines that are no part of the table, folded, without figures. */
  skip: string[];
  /** Titles of tables skipped whole, and whether the marked table's own header stands under one. */
  skipTables?: SkippedLines['skipTables'];
  /** Titles of the tables that list money in and money out apart, in one unsigned column. */
  sections?: TaughtSection[];
  /** The label printed before each balance. */
  balances: { start?: string; end?: string };
  /** The bank's name as the statement prints it, for a bank no parser knows. */
  institution?: string;
  /** How the statement prints (layout-print.helper): shapes and spacing, no figures. */
  print?: LayoutPrint;
}

/** The tags a reading cannot do without. */
const REQUIRED: TeachTag[][] = [['date'], ['description'], ['debit', 'credit', 'amount']];
const MONEY_TAGS: TeachTag[] = ['debit', 'credit', 'amount', 'balance'];
/** A label is the last few words before the balance. */
const LABEL_WORDS = 4;
/** A bank's name is a few words; more is a sentence the user caught along. */
const MAX_INSTITUTION_LENGTH = 80;
/** Groups of tags still missing for a reading, each a choice of one ("debit|credit|amount"). */
export function missingTags(regions: readonly TeachRegion[]): string[] {
  const tags = new Set(regions.map(region => region.tag));
  return REQUIRED.filter(group => !group.some(tag => tags.has(tag))).map(group => group.join('|'));
}

/**
 * Where the column sits. Money is matched by its right edge, so a money
 * column ends where the rightmost figure in the area ends.
 */
function columnFor(rows: PdfTextRow[], region: TeachRegion & { tag: ColumnTag }) {
  const words = wordsIn(rows, region);
  const edge = Math.max(...words.filter(word => hasDigit(word.text)).map(right));
  const isMoney = MONEY_TAGS.includes(region.tag);
  const x1 = isMoney && Number.isFinite(edge) ? edge : region.x1;
  const figures = words.filter(word => hasDigit(word.text));
  // "-120", "11670", "20 000". A mark between digits may be a decimal one ("12.500" of three
  // decimals): it groups thousands ("1,200") only beside sums printed bare ("980") and no "0.500".
  const isBare = (text: string) => parseWholeAmount(text) !== null && !/\d[.,]\d/.test(text);
  const groups =
    figures.some(word => isBare(word.text)) && !figures.some(word => /^\D*0[.,]/.test(word.text));
  const cents = figures.filter(
    word => !(isBare(word.text) || (groups && parseWholeAmount(word.text) !== null)),
  );
  const whole = isMoney && figures.length > cents.length * 2;
  return { role: region.tag as ColumnRole, x0: region.x0, x1, ...(whole && { whole }) };
}

/** The lines an area crosses. */
const linesIn = (rows: PdfTextRow[], region: TeachRegion) =>
  rows.filter(row => wordsIn([row], region).length > 0);

/** A label printed over its figure sits no further above it than this, in points. */
const LABEL_LINE_GAP = 14;

const plainLast = (items: PdfTextItem[]) =>
  items
    .filter(item => !hasDigit(item.text))
    .sort((a, b) => a.x - b.x)
    .slice(-LABEL_WORDS);

/**
 * The label of the one figure the area holds: words the user drew around
 * with it ("Brought forward 1,000.00"), else the words before it on its line,
 * else the line right above it, over the figure. An area over no figure or
 * several (a column) has none, and a transaction row is never a label.
 */
function labelFor(
  rows: PdfTextRow[],
  region: TeachRegion,
  dated: (row: PdfTextRow) => boolean,
): string | undefined {
  const figures = linesIn(rows, region).filter(row =>
    wordsIn([row], region).some(word => hasDigit(word.text)),
  );
  const [line] = figures;
  if (figures.length !== 1 || dated(line)) {
    return undefined;
  }
  const inside = plainLast(wordsIn([line], region));
  const before = plainLast(line.items.filter(item => right(item) <= region.x0));
  const above = rows
    .filter(row => row.page === line.page && row.y < line.y && line.y - row.y <= LABEL_LINE_GAP)
    .filter(row => !dated(row))
    .sort((a, b) => b.y - a.y)[0];
  const over = above ? plainLast(inBand(above, region)) : [];
  const words = [inside, before, over].find(found => found.length > 0);
  return words ? foldText(words.map(item => item.text).join(' ')) : undefined;
}

/** The template the marked areas teach, read off the statement's own words. */
export function templateFromRegions(
  marked: readonly TeachRegion[],
  rows: PdfTextRow[],
): LayoutTemplate {
  const dated = (row: PdfTextRow) => datedRow(row, marked);
  // A column area runs over a transaction row, though its cell there may be
  // blank; one over a title or a summary line ("Brought forward 1,000.00") is
  // no column and teaches nothing.
  const isRow = (row: PdfTextRow) => dated(row) || undatedRow(row, marked, rows);
  const kept = oneOfSingleTags(marked).filter(
    region => !isColumnTag(region.tag) || rows.some(row => runsThrough(row, region) && isRow(row)),
  );
  const sections = taughtSections(rows, kept, dated);
  // Over one column in one table, money out and in are one signed column; in two tables
  // only titles tell them apart, and without them the marks stay as drawn.
  const isSigned = isOneColumn(kept) && !inTwoTables(rows, kept);
  const regions = sections || isSigned ? kept.map(asOneAmount) : kept;
  const columnRegions = regions.filter((region): region is TeachRegion & { tag: ColumnTag } =>
    isColumnTag(region.tag),
  );
  const header = headerLines(rows, regions, columnRegions);
  const phrases = headingsByRole(header, columnRegions);
  const headings = [...new Set(columnRegions.map(region => region.tag as ColumnRole))].flatMap(
    role => {
      const phrase = phrases.get(role);
      return phrase ? [{ phrase, role }] : [];
    },
  );
  const places = headerPlaces(header, columnRegions);
  const isHeader = (row: PdfTextRow) =>
    taughtTableReader({ header: places, columns: [] })(row, null) !== null;
  const balance = (tag: TeachTag) => {
    const region = regions.find(candidate => candidate.tag === tag);
    return region ? labelFor(rows, region, dated) : undefined;
  };
  return {
    headings,
    header: places,
    columns: [
      ...leadColumn(rows.filter(dated), columnRegions),
      ...oneColumnPerRole(columnRegions.map(region => columnFor(rows, region))),
      ...unmarkedMoney(rows.filter(dated), columnRegions),
    ],
    ...skippedLines(rows, regions, isHeader),
    ...(sections && { sections }),
    balances: { start: balance('openingBalance'), end: balance('closingBalance') },
    institution: institutionIn(
      rows,
      regions.find(region => region.tag === 'bankName'),
    ),
    print: layoutPrint(rows, regions, new Map(headings.map(h => [h.phrase, h.role]))),
  };
}

/** Money out and money in told apart by their tables' titles, or by a sign, are one column. */
const asOneAmount = (region: TeachRegion): TeachRegion =>
  region.tag === 'debit' || region.tag === 'credit' ? { ...region, tag: 'amount' } : region;

/** Tags of one thing printed once: drawing one again moves it. Columns, the header and skips add up. */
const SINGLE_TAGS: TeachTag[] = ['openingBalance', 'closingBalance', 'bankName'];

function oneOfSingleTags(regions: readonly TeachRegion[]): TeachRegion[] {
  return regions.filter(
    (region, index) =>
      !(
        SINGLE_TAGS.includes(region.tag) &&
        regions.slice(index + 1).some(later => later.tag === region.tag)
      ),
  );
}

/** A column marked in several areas (down several pages) spans them all. */
function oneColumnPerRole(columns: LayoutTemplate['columns']) {
  const byRole = new Map<ColumnRole, LayoutTemplate['columns'][number]>();
  for (const column of columns) {
    const seen = byRole.get(column.role);
    byRole.set(
      column.role,
      seen
        ? {
            ...seen,
            ...column,
            x0: Math.min(seen.x0, column.x0),
            x1: Math.max(seen.x1, column.x1),
          }
        : column,
    );
  }
  return [...byRole.values()].sort((a, b) => a.x0 - b.x0);
}

/** The bank's name: the area's words without figures (an address or a date is not it). */
function institutionIn(rows: PdfTextRow[], region: TeachRegion | undefined): string | undefined {
  const words = region ? wordsIn(rows, region).filter(item => !hasDigit(item.text)) : [];
  const name = words
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map(item => item.text)
    .join(' ')
    .trim();
  return name && name.length <= MAX_INSTITUTION_LENGTH ? name : undefined;
}

/** One value per taught layout: its headings and columns, not where it was taught. */
export function templateSignature(template: LayoutTemplate): string {
  const lines = [
    ...template.headings.map(heading => `${heading.role}:${heading.phrase}`).sort(),
    template.columns
      .map(column => column.role)
      .filter(role => isColumnTag(role as TeachTag))
      .join(','),
  ];
  return createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 12);
}

/** How the table reader takes the template. */
export function layoutReading(template: LayoutTemplate): LayoutReading {
  const columns = boundTextColumns(template.columns.map(column => ({ ...column, marked: true })));
  return {
    headings: new Map(template.headings.map(heading => [heading.phrase, heading.role])),
    columns: columns.length > 0 ? columns : undefined,
    taught: { header: template.header ?? [], columns },
    // A layout saved before headers were kept is read as it was.
    onlyTaught: template.header !== undefined,
    skipTables: template.skipTables,
    sections: template.sections,
    skip:
      template.skip.length > 0
        ? row => template.skip.some(phrase => plainWords(row.items).includes(phrase))
        : undefined,
  };
}

/** Columns the reader takes as text. */
const TEXT_TAGS: ColumnRole[] = ['date', 'description', 'counterparty'];

/**
 * A text column ends where its area ends: a word right of it that no marked
 * column holds (a running balance the user left unmarked) is no part of the
 * description, so an `other` column takes it.
 */
function boundTextColumns(columns: LayoutColumn[]): LayoutColumn[] {
  const sorted = [...columns].sort((a, b) => a.x0 - b.x0);
  const bounds = sorted
    .filter(column => TEXT_TAGS.includes(column.role))
    .filter(column => !sorted.some(other => other.x0 > column.x0 && other.x0 <= column.x1 + 1))
    .map(column => ({ role: 'other' as const, x0: column.x1 + 1, x1: column.x1 + 1 }));
  return [...sorted, ...bounds].sort((a, b) => a.x0 - b.x0);
}

/**
 * Whether a statement may be in the taught layout: its text carries at least
 * two of the taught headings as whole words. A template taught without
 * headings may fit any file.
 */
export function templateFits(template: LayoutTemplate, text: string): boolean {
  if (template.headings.length === 0) {
    return true;
  }
  const words = ` ${foldText(text).replace(/\s+/g, ' ')} `;
  const found = template.headings.filter(heading => words.includes(` ${heading.phrase} `));
  return found.length >= Math.min(2, template.headings.length);
}

/** The amount printed after a taught label, on the label's own line. */
export function labelledBalance(rows: PdfTextRow[], label: string | undefined): number | null {
  if (!label) {
    return null;
  }
  for (const row of rows) {
    const at = foldText(row.text).indexOf(label);
    if (at !== -1) {
      const [value] = findStatementAmounts(row.text.slice(at + label.length));
      if (value !== undefined) {
        return value;
      }
    }
  }
  return null;
}
