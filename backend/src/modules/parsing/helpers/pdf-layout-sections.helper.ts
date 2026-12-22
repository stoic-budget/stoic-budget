import type { PdfTextItem, PdfTextRow } from '../../../common/utils/pdf-parser.util';
import type { LayoutColumn } from './pdf-layout-columns.helper';
import { parseStatementAmount } from './statement-amount.helper';
import { foldText, parseDateParts } from './statement-date.helper';

/**
 * Statements that list money in and money out under headings of their own
 * ("Deposits and Other Additions", "Withdrawals and Other Deductions"), each
 * row with one unsigned amount and often no column header, the list closed by
 * a totals line. The heading gives every row under it its sign.
 */

export type SectionSign = 'debit' | 'credit';

export interface LayoutSection {
  sign: SectionSign;
  /** Columns read off the section's first row, when no header row names them. */
  columns?: LayoutColumn[];
}

/** Headings, folded, without "(continued)". */
const SECTIONS: Record<SectionSign, string[]> = {
  credit: [
    'deposits',
    'deposits and additions',
    'deposits and other additions',
    'deposits and other credits',
    'deposits and credits',
    'other deposits',
    'electronic deposits',
    'credits',
    'other credits',
    'additions',
    'other additions',
    'deposits credits and interest',
  ],
  debit: [
    'withdrawals',
    'withdrawals and other deductions',
    'withdrawals and other subtractions',
    'withdrawals and deductions',
    'withdrawals and other debits',
    'withdrawals and debits',
    'other withdrawals and debits',
    'other withdrawals',
    'electronic withdrawals',
    'electronic payments',
    'other withdraws',
    'card withdrawals',
    'atm and debit card withdrawals',
    'atm & debit card withdrawals',
    'atm withdrawals and debits',
    'card purchases',
    'debit card purchases',
    'debit card purchases and debits',
    'banking and debit card withdrawals and purchases',
    'debits',
    'other debits',
    'deductions',
    'other deductions',
    'other subtractions',
    'other withdrawals debits and service charges',
    'fees',
    'service fees',
  ],
};

const SECTION_BY_HEADING = new Map<string, SectionSign>(
  (Object.entries(SECTIONS) as [SectionSign, string[]][]).flatMap(([sign, headings]) =>
    headings.map(heading => [heading, sign] as [string, SectionSign]),
  ),
);

/** Words of one heading sit closer than this, in points; a second block on the line sits further. */
const HEADING_GAP = 40;

/**
 * A heading as the section tables print it, folded: "&" and "/" are "and", a footnote
 * star, "(continued)", "(Cont.)" and the account it names after it ("Account #
 * 123456789") are no part of it. A line that also holds a block
 * further right ("Withdrawals & Debits **" over the page's left half and
 * "Total Withdrawals & Debits" over its right) is read by its left block,
 * unless that block holds a figure: "Deposits  $2,869.18" is a summary line.
 */
function headingText(row: PdfTextRow): string {
  const items = [...row.items].sort((a, b) => a.x - b.x);
  const end = items.findIndex(
    (item, index) =>
      index > 0 && item.x - (items[index - 1].x + items[index - 1].width) > HEADING_GAP,
  );
  // A block on the right with a figure in it is a summary line ("Deposits   $2,869.18"), no heading.
  const left =
    end < 0 || items.slice(end).some(item => /\d/.test(item.text)) ? items : items.slice(0, end);
  return (
    foldText(left.map(item => item.text).join(' '))
      .replace(/\(?\bcontinued\b\)?|\(cont\.?\)/g, '')
      .replace(/\s+account\s*(?:#|no\.?|number)\s*[\dx*-]+\s*$/, '')
      .replace(/&/g, ' and ')
      // "Deposits/Other Credits": a slash joins a heading's two names; commas list them.
      .replace(/\s*\/\s*/g, ' and ')
      .replace(/,/g, '')
      .replace(/\*+/g, '')
      .replace(/[\s:.]+$/, '')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/** The sign a section heading gives the rows under it; null for any other line. */
/**
 * A heading that writes its sign: "Deposit / Credit Activity (+)", "Debit
 * Card / POS Activity (-)", the account it is for maybe after it. A summary
 * line puts its figure after the sign ("Credits (+)  9,379.18") and is none.
 */
const SIGNED_HEADING =
  /^[a-z][a-z /&'-]*\((\+|-|−)\)(?:\s*account\s*(?:#|no\.?|number)?:?\s*[\dx*-]+)?$/;

export function readSectionHeading(row: PdfTextRow): SectionSign | null {
  const text = headingText(row);
  const signed = SIGNED_HEADING.exec(text)?.[1];
  return SECTION_BY_HEADING.get(text) ?? (signed ? (signed === '+' ? 'credit' : 'debit') : null);
}

/** "Daily Balance": a list of end-of-day balances follows, and the section above is over. */
export function isDailyBalanceHeading(row: PdfTextRow): boolean {
  return ['daily balance', 'daily balances', 'daily ending balance'].includes(headingText(row));
}

const startsWithDate = (items: PdfTextItem[]) =>
  parseDateParts(items[0].text, 'dmy') !== null || parseDateParts(items[0].text, 'mdy') !== null;

/**
 * Without a header row the section's first row shows its columns: the date
 * first, the text after it, the amount last. Later rows are read against the
 * same columns.
 */
export function sectionColumns(section: LayoutSection, lines: PdfTextRow[]): LayoutColumn[] | null {
  if (section.columns) {
    return section.columns;
  }
  for (const line of lines) {
    const items = [...line.items].sort((a, b) => a.x - b.x);
    const amount = items[items.length - 1];
    if (items.length < 3 || !startsWithDate(items) || parseStatementAmount(amount.text) === null) {
      continue;
    }
    section.columns = [
      { role: 'date', x0: items[0].x, x1: items[0].x + items[0].width },
      { role: 'description', x0: items[1].x, x1: items[items.length - 2].x },
      { role: section.sign, x0: amount.x, x1: amount.x + amount.width },
    ];
    return section.columns;
  }
  return null;
}

/**
 * A wrapped line of a row's text starts under the text column; a footer or a
 * note that happens to sit close below starts elsewhere.
 */
export function alignsWithSectionText(section: LayoutSection | undefined, line: PdfTextRow) {
  const text = section?.columns?.find(column => column.role === 'description');
  if (!text) {
    return true;
  }
  const start = Math.min(...line.items.map(item => item.x));
  return Math.abs(start - text.x0) <= 4;
}

/** A row under a section heading takes the heading's sign, whatever column its amount sits in. */
export function signBySection<T extends { debit?: number; credit?: number; amount?: number }>(
  row: T,
  sign: SectionSign,
): T {
  const value = row.amount ?? row.debit ?? row.credit;
  if (value === undefined) {
    return row;
  }
  const { amount: _amount, debit: _debit, credit: _credit, ...rest } = row;
  return { ...rest, [sign]: Math.abs(value) } as T;
}

/** A deposits or withdrawals section closed by its totals line: printed and read. */
export interface SectionTotal {
  sign: SectionSign;
  printed: number;
  read: number;
}

/**
 * The total a line of money alone closes the section with. A heading in a
 * summary ("Deposits 15,450.75") closes with no rows read under it: no total.
 */
export function sectionTotal(
  { sign }: LayoutSection,
  amounts: readonly { value: number }[],
  read: number,
): SectionTotal[] {
  return amounts.length === 1 && read > 0
    ? [{ sign, printed: Math.abs(amounts[0].value), read }]
    : [];
}
