import type { CategorySummary } from '@/app/lib/contracts';

export interface UsualSpending {
  amount: number;
  /** First and last month the average is made of, `YYYY-MM`. */
  from: string;
  to: string;
}

/**
 * The category's usual month, from the months the average is made of: not the
 * running one, and not those without a row. Nothing when no full month has a row,
 * or a month is unrated, rather than a figure that could mislead.
 */
export function usualSpending(summary: CategorySummary | undefined): UsualSpending | null {
  if (!summary || summary.averagePerMonth === null || summary.averagePerMonth <= 0) {
    return null;
  }
  const used = summary.months
    .slice(0, -1)
    .filter(entry => entry.amount !== null && entry.amount !== 0)
    .map(entry => entry.month);
  if (used.length === 0) {
    return null;
  }
  return { amount: summary.averagePerMonth, from: used[0], to: used[used.length - 1] };
}

/** `Sep–Nov`, or `Nov` for one month; the year joins in when the months span two. */
export function monthRange(spending: UsualSpending, locale: string): string {
  const [fromYear, toYear] = [spending.from.slice(0, 4), spending.to.slice(0, 4)];
  const label = (month: string, withYear: boolean) =>
    new Intl.DateTimeFormat(locale, {
      month: 'short',
      ...(withYear ? { year: 'numeric' } : {}),
      timeZone: 'UTC',
    }).format(new Date(`${month}-01T00:00:00Z`));
  if (spending.from === spending.to) {
    return label(spending.to, false);
  }
  const withYear = fromYear !== toYear;
  return `${label(spending.from, withYear)}–${label(spending.to, withYear)}`;
}
