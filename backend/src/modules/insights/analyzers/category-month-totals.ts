import type { DayRow } from '../../exchange-rates/day-converter';
import type { ResolvedPayPeriod } from '../../pay-period/pay-period.service';
import { dayOfRow, monthBounds, monthsBetween } from './month-bounds';
import { convertOrNull } from './unrated-rows';

export interface CategoryMonthTotal {
  categoryId: string;
  categoryName: string;
  monthIndex: number;
  total: number;
  /** A row of this category in this month has no rate: the total is unknown (and 0 here). */
  unknown?: boolean;
}

type CategoryRow = DayRow<'categoryId' | 'categoryName' | 'month' | 'total' | 'count'>;

/**
 * Rows per category and day, folded into one total per category and month in the workspace
 * currency. A category with a row in a currency with no rate is kept and marked `unknown`: it gives
 * no trend, and a ranking that could hide it from the top must not be given.
 *
 * Only the past months the workspace has data for are kept (`observedMonths`): a month before its
 * first row is missing data, not a month of no spending. `rows` reach one month further back than
 * `months`, to tell whether the oldest of them has data from its first day.
 */
export function foldCategoryMonths(
  rows: CategoryRow[],
  convert: (row: CategoryRow, amount: string | number) => number,
  now: Date,
  payPeriod: ResolvedPayPeriod | undefined,
  months: number,
): CategoryMonthTotal[] {
  const totals = new Map<string, CategoryMonthTotal>();
  const unrated = new Set<string>();
  const observed = observedMonths(rows, now, payPeriod, months);
  for (const row of rows) {
    const monthIndex = monthsBetween(dayOfRow(row.month), now, payPeriod);
    if (monthIndex > observed) {
      continue;
    }
    const key = `${row.categoryId}:${monthIndex}`;
    const entry = totals.get(key) ?? {
      categoryId: row.categoryId,
      categoryName: row.categoryName,
      monthIndex,
      total: 0,
    };
    const amount = convertOrNull(convert, row, row.total);
    if (amount === null) unrated.add(key);
    else entry.total += amount;
    totals.set(key, entry);
  }
  return [...totals.values()].map(entry =>
    unrated.has(`${entry.categoryId}:${entry.monthIndex}`) ? { ...entry, unknown: true } : entry,
  );
}

/**
 * Each category's average over the past months the totals hold (see `foldCategoryMonths`), a month
 * it spent nothing in counting as 0.
 */
export function trailingAverages(totals: CategoryMonthTotal[]): Map<string, number> {
  const months = Math.max(1, ...totals.map(total => total.monthIndex));
  const averages = new Map<string, number>();
  for (const row of totals.filter(item => item.monthIndex !== 0)) {
    averages.set(row.categoryId, (averages.get(row.categoryId) ?? 0) + row.total / months);
  }
  return averages;
}

/**
 * Past months, counted back without a break, that have data from their first day: a month counts
 * when the month before it has a row too, or when its own first row is on its first day. A month
 * the data begins halfway through would read as a cheap one, as in `spending-history`.
 */
function observedMonths(
  rows: CategoryRow[],
  now: Date,
  payPeriod: ResolvedPayPeriod | undefined,
  months: number,
): number {
  const firstDay = new Map<number, number>();
  for (const row of rows) {
    const day = dayOfRow(row.month);
    const monthIndex = monthsBetween(day, now, payPeriod);
    firstDay.set(monthIndex, Math.min(firstDay.get(monthIndex) ?? Infinity, day.getTime()));
  }
  let observed = 0;
  while (observed < months) {
    const monthsAgo = observed + 1;
    const first = firstDay.get(monthsAgo);
    const start = monthBounds(now, monthsAgo, payPeriod).start.getTime();
    if (first === undefined || (!firstDay.has(monthsAgo + 1) && first > start)) {
      break;
    }
    observed += 1;
  }
  return observed;
}
