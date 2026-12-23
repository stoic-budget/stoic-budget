import { previousPeriod } from './cash-flow-map.util';

/** Which earlier window a report is held against. */
export type CompareTo = 'previous' | 'year';

/**
 * The same dates a year earlier.
 *
 * Kept as dates rather than "365 days ago", so a yearly comparison lines up
 * month with month, which is what people mean by "versus last year".
 */
export function sameRangeLastYear(from: string, to: string): { from: string; to: string } {
  const shift = (date: string, isEnd: boolean): string => {
    const [y, m, d] = date.split('-').map(Number);
    // 29 February has no counterpart in an ordinary year: it becomes 28 February.
    const lastDay = new Date(y - 1, m, 0).getDate();
    // A range that ends on a month's last day ends on that month's last day a year
    // earlier too: February 2025 is held against all of February 2024 (#1844).
    const endsMonth = isEnd && d === new Date(y, m, 0).getDate();
    const day = endsMonth ? lastDay : Math.min(d, lastDay);
    return `${y - 1}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  };
  return { from: shift(from, false), to: shift(to, true) };
}

/** The earlier window for a period: the one just before it, or the same dates last year. */
export function comparisonPeriod(
  from: string,
  to: string,
  compareTo: CompareTo = 'previous',
): { from: string; to: string } {
  return compareTo === 'year' ? sameRangeLastYear(from, to) : previousPeriod(from, to);
}
