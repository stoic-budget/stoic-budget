import type { StatementFilters } from '../filters/statement-filters';
import { sortByGroup } from '../filters/statement-groups';
import { isReceiptDerivedStatement } from '../StatementsListView.utils';
import { resolveStatementAddedTime, resolveStatementSortDate } from '../statement-dates';
import type { StatementsStatement as Statement } from './statementsViewTypes';

interface DocumentStatementsParams {
  statements: Statement[];
  search: string;
  receiptStatements: Statement[];
}

const SEARCH_AMOUNT_PATTERN = /^\d[\d ]*(?:[.,](\d{1,2}))?$/;

/**
 * Same reading as the server's search: "12" finds 12.49, "12.5" finds 12.57,
 * "12.50" only 12.50, and "1 200,50" is 1200.50.
 */
function matchesSearchAmount(amount: number | string | null | undefined, q: string): boolean {
  const match = SEARCH_AMOUNT_PATTERN.exec(q);
  const value = Math.abs(Number(amount));
  if (!match || amount === null || amount === undefined || !Number.isFinite(value)) {
    return false;
  }
  const scale = match[1]?.length ?? 0;
  const [whole, cents] = value.toFixed(2).split('.'); // not money: matches what someone typed against an amount
  const truncated = scale > 0 ? `${whole}.${cents.slice(0, scale)}` : whole;
  return Number(truncated) === Number(q.replace(/ /g, '').replace(',', '.')); // not money: a typed search text compared with an amount, not an amount that is saved
}

// Receipts come from their own paged endpoint, so the search reaches them here,
// on the fields a receipt row has.
function matchesSearch(s: Statement, q: string): boolean {
  return (
    s.fileName.toLowerCase().includes(q) ||
    (s.subject ?? '').toLowerCase().includes(q) ||
    (s.sender ?? '').toLowerCase().includes(q) ||
    (s.parsedData?.vendor ?? '').toLowerCase().includes(q) ||
    (s.category?.name ?? '').toLowerCase().includes(q) ||
    matchesSearchAmount(s.totalDebit, q)
  );
}

/**
 * Every document: uploaded statements plus receipts. A scan's own statement is
 * left out, its receipt row stands for it.
 */
export function buildDocumentStatements({
  statements,
  search,
  receiptStatements,
}: DocumentStatementsParams): Statement[] {
  const baseStatements = statements.filter(s => !isReceiptDerivedStatement(s));
  const q = search.trim().toLowerCase();
  const receiptFiltered =
    q.length > 0 ? receiptStatements.filter(s => matchesSearch(s, q)) : receiptStatements;

  return [...receiptFiltered, ...baseStatements].sort(
    (a, b) => resolveStatementAddedTime(b) - resolveStatementAddedTime(a),
  );
}

/** The calendar day (local midnight) a row prints, the same day Group by → Date puts it under. */
const shownDay = (s: Statement): number => {
  const time = resolveStatementSortDate(s);
  return time ? new Date(time).setHours(0, 0, 0, 0) : 0;
};

function compareByDate(l: Statement, r: Statement): number {
  // By the day the row prints, so the Date column reads in order: a receipt's own
  // date (its upload day when none was read), a statement's period end.
  const shown = shownDay(l) - shownDay(r);
  if (shown !== 0) {
    return shown;
  }
  // The same day: the later upload counts as the newer one, so the order does not
  // hang on the ids, which are random.
  const diff = resolveStatementAddedTime(l) - resolveStatementAddedTime(r);
  return diff !== 0 ? diff : l.id.localeCompare(r.id);
}

/**
 * The order on screen: by date in the direction the Date header shows and, with
 * Group by on, by the grouped value first. Days follow the header's direction too;
 * the other groups always go up, A to Z and from the smallest amount.
 */
export function sortStatements(
  statements: Statement[],
  direction: 'asc' | 'desc',
  grouping: Pick<StatementFilters, 'groupBy' | 'amountView'>,
): Statement[] {
  const factor = direction === 'asc' ? 1 : -1;
  const byDate = (l: Statement, r: Statement): number => compareByDate(l, r) * factor;
  return grouping.groupBy
    ? sortByGroup(statements, grouping, grouping.groupBy === 'date' ? factor : 1, byDate)
    : [...statements].sort(byDate);
}
