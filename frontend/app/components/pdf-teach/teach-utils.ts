import type { ContractType } from '@/app/lib/query-fn-schema';
import { unreadFile } from '@/app/lib/unread-file';

/**
 * Marking a statement the parser could not read: areas drawn on its pages,
 * each tagged with what it holds. Coordinates are the parser's own, points
 * from the page's top left, so what the user marks is what the parser reads.
 */

export type TeachRegion = ContractType<'TeachRegion'>;
export type TeachTag = TeachRegion['tag'];
export type LayoutWord = ContractType<'StatementLayoutWords'>['words'][number];
export type TeachPreview = ContractType<'TeachLayoutPreview'>;

/** Tags in the order the toolbar shows them; the first nine have number keys. */
export const TEACH_TAGS: TeachTag[] = [
  'date',
  'description',
  'debit',
  'credit',
  'amount',
  'balance',
  'counterparty',
  'header',
  'skip',
  'openingBalance',
  'closingBalance',
  'bankName',
];

/** Each tag's tone: a token, so both themes hold. */
export const TAG_TONE: Record<TeachTag, string> = {
  date: 'var(--merchant-tone-3)',
  description: 'var(--merchant-tone-1)',
  counterparty: 'var(--merchant-tone-7)',
  debit: 'var(--money-down)',
  credit: 'var(--money-up)',
  amount: 'var(--merchant-tone-4)',
  balance: 'var(--merchant-tone-11)',
  header: 'var(--merchant-tone-8)',
  skip: 'var(--cat-tone-other)',
  openingBalance: 'var(--merchant-tone-6)',
  closingBalance: 'var(--merchant-tone-10)',
  bankName: 'var(--merchant-tone-5)',
};

/** Tags for a column of the transactions table, drawn down over its rows. */
const COLUMN_TAGS = new Set<TeachTag>([
  'date',
  'description',
  'counterparty',
  'debit',
  'credit',
  'amount',
  'balance',
]);
/** Tags for one printed figure. */
const ONE_FIGURE_TAGS = new Set<TeachTag>(['openingBalance', 'closingBalance']);

/** Why an area does not look like what its tag stands for. */
export type RegionWarning = 'notColumn' | 'notOneFigure';

/** What a reading cannot do without: each group needs one of its tags. */
export const REQUIRED_TAGS: TeachTag[][] = [
  ['date'],
  ['description'],
  ['debit', 'credit', 'amount'],
];

/** A drag shorter than this, in points, is a click, not an area. */
export const MIN_REGION_SIZE = 4;

export interface Point {
  x: number;
  y: number;
}

export function rectBetween(a: Point, b: Point) {
  return {
    x0: Math.min(a.x, b.x),
    y0: Math.min(a.y, b.y),
    x1: Math.max(a.x, b.x),
    y1: Math.max(a.y, b.y),
  };
}

export function isAreaBigEnough(rect: { x0: number; y0: number; x1: number; y1: number }) {
  return rect.x1 - rect.x0 >= MIN_REGION_SIZE && rect.y1 - rect.y0 >= MIN_REGION_SIZE;
}

/** Words whose middle lies inside the area, as the parser takes them. */
export function wordsInRegion(words: readonly LayoutWord[], region: TeachRegion): LayoutWord[] {
  return words.filter(word => {
    const x = word.x + word.width / 2;
    const y = word.y + word.height / 2;
    return (
      word.page === region.page &&
      x >= region.x0 &&
      x <= region.x1 &&
      y >= region.y0 &&
      y <= region.y1
    );
  });
}

/** Tags of one thing printed once; every other tag may be marked in as many areas as it takes. */
const SINGLE_TAGS = new Set<TeachTag>(['openingBalance', 'closingBalance', 'bankName']);

/**
 * The areas with one more drawn. A column, the header or a skip adds up (the
 * table on every page); a single tag drawn again moves to the new area.
 */
export function withRegion(regions: readonly TeachRegion[], region: TeachRegion): TeachRegion[] {
  const moves = SINGLE_TAGS.has(region.tag);
  return [...regions.filter(other => !moves || other.tag !== region.tag), region];
}

const lineKey = (word: LayoutWord) => `${word.page}:${Math.round(word.y)}`;

/** Two words start this close, in points, when one is printed over the other. */
const OVERPRINT_GAP = 3;
/**
 * Overprinted words it takes to call the file edited: text turned sideways in
 * a margin stacks a few words at one spot too (four in some bank statements).
 */
const MIN_OVERPRINTED = 10;

/**
 * Whether the file holds text under its text: an edited PDF keeps the old
 * words under the ones drawn over them ("Jun" under "Jan", "1,546.61" under
 * "2,448.00"), and the parser reads both. Only different words count: the
 * same word printed twice is how some PDFs draw bold.
 */
export function hasTextUnderText(words: readonly LayoutWord[]): boolean {
  const sorted = [...words].sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);
  let overprinted = 0;
  sorted.forEach((word, index) => {
    for (let next = index + 1; next < sorted.length; next += 1) {
      const other = sorted[next];
      const near = Math.min(word.height, other.height) / 2;
      if (other.page !== word.page || other.y - word.y >= near) {
        break;
      }
      if (Math.abs(other.x - word.x) < OVERPRINT_GAP && other.text !== word.text) {
        overprinted += 1;
        break;
      }
    }
  });
  return overprinted >= MIN_OVERPRINTED;
}

/** Whether the line runs through the area's height, whatever stands on it there. */
function runsThrough(line: readonly LayoutWord[], area: TeachRegion): boolean {
  const middle = line[0].y + line[0].height / 2;
  return line[0].page === area.page && middle >= area.y0 && middle <= area.y1;
}

/**
 * Whether a line is a transaction row, as the parser judges it
 * (layout-template-rows.helper): its first word opens a date, or, on a line a
 * Date area covers beside a marked description, the first word under that area
 * does (a date printed right of the text, or after the row's number).
 */
function isDatedLine(line: readonly LayoutWord[], marked: readonly TeachRegion[]): boolean {
  const texts = marked.filter(area => area.tag === 'description');
  return (
    line[0].opensDate ||
    marked.some(
      date =>
        date.tag === 'date' &&
        texts.some(text => date.x0 > text.x0 || runsThrough(line, text)) &&
        wordsInRegion(line, date).length > 0 &&
        (line.find(word => word.x + word.width > date.x0 && word.x < date.x1)?.opensDate ?? false),
    )
  );
}

/** A figure with cents, whichever mark parts them. */
const SUM = /\d[.,]\d{2}(?!\d)/;

/**
 * Whether a line is a later row of a day whose date is printed once: words
 * under a marked description and a sum, somewhere under a dated row.
 */
function isUndatedRow(
  line: readonly LayoutWord[],
  marked: readonly TeachRegion[],
  dated: readonly LayoutWord[][],
): boolean {
  const first = line.find(word => !SUM.test(word.text));
  return (
    first !== undefined &&
    line.some(word => SUM.test(word.text)) &&
    marked.some(
      text =>
        text.tag === 'description' && first.x + first.width / 2 >= text.x0 && first.x <= text.x1,
    ) &&
    dated.some(([other]) => other.page === first.page && other.y < first.y)
  );
}

/** The words of each printed line, left to right. */
function linesOf(words: readonly LayoutWord[]): LayoutWord[][] {
  const lines = new Map<number, LayoutWord[]>();
  for (const word of words) {
    lines.set(word.line, [...(lines.get(word.line) ?? []), word]);
  }
  return [...lines.values()].map(line => line.sort((a, b) => a.x - b.x));
}

/**
 * The first look of an area against its tag, as the parser will judge it:
 * a column runs over at least one transaction row (judged with the areas
 * `marked`), though its cell there may be blank; one figure is one line with a
 * figure, not a whole column. With text under the text (`hasTextUnderText`) no
 * line reads as dated, so a column is not judged.
 */
export function regionWarning(
  region: TeachRegion,
  words: readonly LayoutWord[],
  textUnderText = false,
  marked: readonly TeachRegion[] = [],
): RegionWarning | null {
  if (COLUMN_TAGS.has(region.tag)) {
    const lines = linesOf(words);
    const dated = lines.filter(line => isDatedLine(line, marked));
    const isColumn = lines.some(
      line =>
        runsThrough(line, region) && (dated.includes(line) || isUndatedRow(line, marked, dated)),
    );
    return textUnderText || isColumn ? null : 'notColumn';
  }
  if (ONE_FIGURE_TAGS.has(region.tag)) {
    const figures = wordsInRegion(words, region).filter(word => /\d/.test(word.text));
    return new Set(figures.map(lineKey)).size > 1 ? 'notOneFigure' : null;
  }
  return null;
}

/** The warnings of all the areas, one per kind, naming each tag once. */
export function regionWarnings(
  regions: readonly TeachRegion[],
  words: readonly LayoutWord[],
  textUnderText = false,
): { kind: RegionWarning; tags: TeachTag[] }[] {
  const byKind = new Map<RegionWarning, Set<TeachTag>>();
  for (const region of regions) {
    const kind = regionWarning(region, words, textUnderText, regions);
    if (kind) {
      byKind.set(kind, (byKind.get(kind) ?? new Set()).add(region.tag));
    }
  }
  return [...byKind].map(([kind, tags]) => ({ kind, tags: [...tags] }));
}

/** Required groups no area is tagged with yet. */
export function missingGroups(regions: readonly TeachRegion[]): TeachTag[][] {
  const tags = new Set(regions.map(region => region.tag));
  return REQUIRED_TAGS.filter(group => !group.some(tag => tags.has(tag)));
}

/** The tag to draw next: the first one still required, else the one in hand. */
export function nextTag(regions: readonly TeachRegion[], current: TeachTag): TeachTag {
  return missingGroups(regions)[0]?.[0] ?? current;
}

type Teachable = {
  status: string;
  fileType: string;
  source?: string;
  parsingDetails?: {
    validation?: { reasonCodes?: readonly string[] | null } | null;
    passwordRequired?: boolean | null;
    fileDamaged?: boolean | null;
    fileUnreadable?: boolean | null;
  } | null;
};

/** Codes a changed layout leaves behind (statement-validation.helper on the server). */
const LAYOUT_REASONS = [
  'nothing_extracted',
  'no_rows_kept',
  'balance_chain',
  'printed_totals',
  'section_totals',
];
/** Codes of a reading that may miss rows or misread them, though its sum is worth showing. */
const DOUBT_REASONS = ['balance_mismatch', 'printed_balances', 'rows_dropped'];

const isTaughtFile = ({ fileType, source }: Teachable) => fileType === 'pdf' && source !== 'scan';

const heldFor = ({ status, parsingDetails }: Teachable, codes: readonly string[]) =>
  status === 'needs_review' &&
  (parsingDetails?.validation?.reasonCodes ?? []).some(code => codes.includes(code));

/**
 * Whether the statement is one to teach rather than show a sum for: a PDF the
 * parser failed on, read nothing from, or read wrongly by its own checks. Not
 * one locked with a password or damaged: there is no page to mark in it.
 */
export function canTeach(statement: Teachable): boolean {
  return (
    isTaughtFile(statement) &&
    !unreadFile(statement.parsingDetails) &&
    (statement.status === 'error' || heldFor(statement, LAYOUT_REASONS))
  );
}

/**
 * Whether to offer teaching beside confirming a statement held for review: also
 * when only its balances disagree with the rows, most often because rows are missing.
 */
export function canTeachReview(statement: Teachable): boolean {
  return isTaughtFile(statement) && heldFor(statement, [...LAYOUT_REASONS, ...DOUBT_REASONS]);
}
