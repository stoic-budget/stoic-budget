import type { DayRow } from '../../exchange-rates/day-converter';
import type { ResolvedPayPeriod } from '../../pay-period/pay-period.service';
import { dayOfRow, monthsBetween } from './month-bounds';
import { convertOrNull } from './unrated-rows';

export interface CategoryMonthTotal {
  categoryId: string;
  categoryName: string;
  monthIndex: number;
  total: number;
}

type CategoryRow = DayRow<'categoryId' | 'categoryName' | 'month' | 'total' | 'count'>;

/**
 * Rows per category and day, folded into one total per category and month in the workspace
 * currency. A category with a row in a currency with no rate is unknown: it gives no trend.
 */
export function foldCategoryMonths(
  rows: CategoryRow[],
  convert: (row: CategoryRow, amount: string | number) => number,
  now: Date,
  payPeriod?: ResolvedPayPeriod,
): CategoryMonthTotal[] {
  const totals = new Map<string, CategoryMonthTotal>();
  const unrated = new Set<string>();
  for (const row of rows) {
    const monthIndex = monthsBetween(dayOfRow(row.month), now, payPeriod);
    const key = `${row.categoryId}:${monthIndex}`;
    const entry = totals.get(key) ?? {
      categoryId: row.categoryId,
      categoryName: row.categoryName,
      monthIndex,
      total: 0,
    };
    const amount = convertOrNull(convert, row, row.total);
    if (amount === null) unrated.add(row.categoryId);
    else entry.total += amount;
    totals.set(key, entry);
  }
  return [...totals.values()].filter(entry => !unrated.has(entry.categoryId));
}
