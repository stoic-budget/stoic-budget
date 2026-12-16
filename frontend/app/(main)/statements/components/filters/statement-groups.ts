import { getStatementDisplayMerchant } from '@/app/lib/statement-status';
import { getBankDisplayName } from '../statement-state';
import type { StatementAmountView } from './amount-view';
import {
  hasErrors,
  hasNoTotal,
  isStoreReceipt,
  resolveReceiptDate,
  resolveStatementAmount,
  resolveStatementDateValue,
  toDateOnly,
} from './statement-filter-internals';
import type { StatementFilterItem, StatementFilters } from './statement-filters';

type GroupSortValue = string | number;

/** The day a row prints. A receipt prints when it came in, not the date on the paper. */
const resolveShownDateValue = (s: StatementFilterItem): string =>
  isStoreReceipt(s)
    ? s.receivedAt || s.createdAt || resolveReceiptDate(s)
    : resolveStatementDateValue(s);

/** Stored statuses a row does not tell apart: it says "Completed", "Processing" or "To review". */
const SHOWN_STATUS: Record<string, string> = {
  parsed: 'completed',
  validated: 'completed',
  uploaded: 'processing',
  new: 'processing',
  draft: 'needs_review',
  reviewed: 'needs_review',
};

const resolveShownStatus = (s: StatementFilterItem): string => {
  const status = (s.status || '').toLowerCase();
  return hasErrors(s) ? 'error' : (SHOWN_STATUS[status] ?? status);
};

/** The bank, and inside "Other bank" the name a statement gives itself, which is what its row prints. */
const resolveShownBank = (s: StatementFilterItem): string => {
  const bank = s.bankName ? getBankDisplayName(s.bankName) : '';
  const metadataExtracted = s.parsingDetails?.metadataExtracted;
  const printed = getStatementDisplayMerchant(
    { bankName: s.bankName, parsingDetails: { metadataExtracted } },
    bank,
  );
  return `${bank} ${printed}`.toLowerCase();
};

/** Rows that read the same on screen get the same value. */
const GROUP_SORT_RESOLVERS: Record<
  string,
  (s: StatementFilterItem, view: StatementAmountView | null) => GroupSortValue
> = {
  date: s => toDateOnly(resolveShownDateValue(s))?.getTime() ?? 0,
  status: resolveShownStatus,
  type: s => (s.fileType || '').toLowerCase(),
  bank: resolveShownBank,
  user: s => (s.user?.name || s.user?.email || '').toLowerCase(),
  // To the stored scale, so that a net of 0.30 - 0.10 equals 0.20.
  amount: (s, view) =>
    hasNoTotal(s) ? Number.POSITIVE_INFINITY : Number(resolveStatementAmount(s, view).toFixed(4)), // not money: a sort key
};

const resolveGroupSortValue = (
  statement: StatementFilterItem,
  groupBy: string,
  view: StatementAmountView | null = null,
): GroupSortValue => GROUP_SORT_RESOLVERS[groupBy]?.(statement, view) ?? 0;

const compareGroupValues = (a: unknown, b: unknown): number => {
  if (typeof a === 'number' && typeof b === 'number') {
    return a - b;
  }
  return String(a).localeCompare(String(b));
};

/** Sorted by the grouped value; `compareWithin` orders the rows of one group. */
export const sortByGroup = <T extends StatementFilterItem>(
  statements: T[],
  { groupBy, amountView }: Pick<StatementFilters, 'groupBy' | 'amountView'>,
  groupFactor: 1 | -1 = 1,
  compareWithin: (a: T, b: T) => number = () => 0,
): T[] =>
  statements
    // Once per row: a bank's name is slow to look up.
    .map(statement => ({
      statement,
      group: resolveGroupSortValue(statement, groupBy || '', amountView),
    }))
    .sort(
      (a, b) =>
        compareGroupValues(a.group, b.group) * groupFactor ||
        compareWithin(a.statement, b.statement),
    )
    .map(({ statement }) => statement);
