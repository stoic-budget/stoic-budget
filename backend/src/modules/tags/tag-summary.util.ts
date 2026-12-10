import { roundToScale } from '../../common/utils/money.util';
import type { TagSummary } from '../../contracts';
import { formatDay } from '../../contracts/money/day';
import { rankPayees, TOP_PAYEES } from '../categories/category-summary.util';
import { byYear, tagRhythm, todayUtc } from './tag-rhythm.util';

/** One group of counted tagged rows: a day, a side, a category and a payee. */
export interface TagSummaryRow {
  /** `YYYY-MM-DD`. */
  day: string;
  type: 'income' | 'expense';
  categoryId: string | null;
  payeeId: string | null;
  count: number;
  /** Already converted into the summary's currency. */
  amount: number;
  /** No rate: `amount` leaves it out, so no figure holding it can be told. */
  unrated?: boolean;
}

/** The most month bars the page draws: the latest two years of a longer span. */
export const MAX_MONTHS = 24;

/** Every `YYYY-MM` from `first` to `last`, both included, at most the last `MAX_MONTHS`. */
export function monthsBetween(first: string, last: string): string[] {
  const [lastYear, lastMonth] = last.split('-').map(Number);
  const [firstYear, firstMonth] = first.split('-').map(Number);
  const span = (lastYear - firstYear) * 12 + (lastMonth - firstMonth) + 1;
  return Array.from({ length: Math.min(Math.max(span, 1), MAX_MONTHS) }, (_, index) => {
    const date = new Date(Date.UTC(lastYear, lastMonth - 1 - index, 1));
    return formatDay(date).slice(0, 7);
  }).reverse();
}

/**
 * The tag page's figures from its converted rows: both sides over all time,
 * the span the tag was used in, and the larger side by month, by category and
 * by payee. The bars run from the first to the last month of the side they
 * show; a month between without a row is a bar of zero.
 */
export function summarizeTag(
  rows: TagSummaryRow[],
  names: { categories: Map<string, string>; payees: Map<string, string> },
  today = todayUtc(),
  currency?: string,
): Omit<TagSummary, 'tag' | 'currency' | 'missingRates'> {
  const money = (value: number) => roundToScale(value, currency);
  const total = { income: 0, expense: 0 };
  for (const row of rows) {
    total[row.type] += row.amount;
  }
  // The larger side by the rows that have a rate; a tag with one side only shows that one.
  const direction =
    total.income > total.expense || rows.every(row => row.type === 'income')
      ? rows.length > 0
        ? 'income'
        : 'expense'
      : 'expense';
  const days = rows.map(row => row.day).sort();
  const firstDate = days[0] ?? null;
  const lastDate = days.at(-1) ?? null;
  // The bars span the side they plot: a late refund must not push old spending out of view.
  const plotted = rows
    .filter(row => row.type === direction)
    .map(row => row.day.slice(0, 7))
    .sort();

  const byMonth = new Map<string, number>();
  const byCategory = new Map<string | null, number>();
  const byPayee = new Map<string, { amount: number; count: number }>();
  const unrated = {
    months: new Set<string>(),
    categories: new Set<string | null>(),
    payees: new Set<string>(),
    years: new Set<number>(),
  };
  for (const row of rows.filter(entry => entry.type === direction)) {
    const month = row.day.slice(0, 7);
    if (row.unrated) {
      unrated.months.add(month);
      unrated.categories.add(row.categoryId);
      unrated.years.add(Number(row.day.slice(0, 4)));
      if (row.payeeId) unrated.payees.add(row.payeeId);
    }
    byMonth.set(month, (byMonth.get(month) ?? 0) + row.amount);
    byCategory.set(row.categoryId, (byCategory.get(row.categoryId) ?? 0) + row.amount);
    if (row.payeeId) {
      const payee = byPayee.get(row.payeeId) ?? { amount: 0, count: 0 };
      payee.amount += row.amount;
      payee.count += row.count;
      byPayee.set(row.payeeId, payee);
    }
  }

  const sideUnrated = (type: string) => rows.some(row => row.unrated && row.type === type);
  const known = [...byPayee].filter(([id]) => !unrated.payees.has(id));
  // An unknown amount may be the largest: it leads each ranking.
  const rank = (amount: number | null) => amount ?? Number.MAX_VALUE;

  return {
    spent: sideUnrated('expense') ? null : money(total.expense),
    received: sideUnrated('income') ? null : money(total.income),
    net: rows.some(row => row.unrated) ? null : money(total.income - total.expense),
    firstDate,
    lastDate,
    direction,
    months:
      plotted.length > 0
        ? monthsBetween(plotted[0], plotted[plotted.length - 1]).map(month => ({
            month,
            amount: unrated.months.has(month) ? null : money(byMonth.get(month) ?? 0),
          }))
        : [],
    categories: [...byCategory]
      .filter(([id, amount]) => amount !== 0 || unrated.categories.has(id))
      .map(([id, amount]) => ({
        id,
        name: id ? (names.categories.get(id) ?? null) : null,
        amount: unrated.categories.has(id) ? null : money(amount),
      }))
      .sort((a, b) => rank(b.amount) - rank(a.amount)),
    topPayees: [
      ...[...byPayee]
        .filter(([id]) => unrated.payees.has(id) && names.payees.has(id))
        .map(([id, { count }]) => ({
          id,
          name: names.payees.get(id) as string,
          amount: null,
          count,
        })),
      ...rankPayees(new Map(known), names.payees, currency),
    ].slice(0, TOP_PAYEES),
    // When, how often and how much a year: what a habit is read by.
    daysSinceLast: tagRhythm(days, today).daysSinceLast,
    longestGapDays: tagRhythm(
      rows.filter(row => row.type === direction).map(row => row.day),
      today,
    ).longestGapDays,
    years: byYear(
      rows.filter(row => row.type === direction),
      currency,
    ).map(year => (unrated.years.has(year.year) ? { ...year, amount: null } : year)),
  };
}
