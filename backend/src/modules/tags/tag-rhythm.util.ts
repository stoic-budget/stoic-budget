/**
 * How often a tag comes back, for the tag page and the habits: the days since
 * it was last used, the longest break between two uses (or since the last one,
 * if that is longer) and what it came to each calendar year.
 */

import { localDay } from '../../common/recurrence/date-only';
import { roundToScale } from '../../common/utils/money.util';

const DAY_MS = 86_400_000;

/** Whole days from one `YYYY-MM-DD` to another. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/** Today as `YYYY-MM-DD` in UTC, the way the rows' days are stored. */
export function todayUtc(): string {
  return localDay(new Date());
}

/**
 * `days`: the days (`YYYY-MM-DD`) the tag was used, in any order and with
 * repeats. Days after `today` (a row dated ahead) count as used today.
 */
export function tagRhythm(
  days: readonly string[],
  today: string,
): { daysSinceLast: number | null; longestGapDays: number | null } {
  const used = [...new Set(days.map(day => (day > today ? today : day)))].sort();
  if (used.length === 0) {
    return { daysSinceLast: null, longestGapDays: null };
  }
  const daysSinceLast = daysBetween(used[used.length - 1], today);
  let longestGapDays = daysSinceLast;
  for (let index = 1; index < used.length; index += 1) {
    longestGapDays = Math.max(longestGapDays, daysBetween(used[index - 1], used[index]));
  }
  return { daysSinceLast, longestGapDays };
}

/** Amounts and uses by calendar year, oldest first. */
export function byYear(
  rows: ReadonlyArray<{ day: string; amount: number; count: number }>,
  currency?: string,
): Array<{ year: number; amount: number; count: number }> {
  const years = new Map<number, { amount: number; count: number }>();
  for (const row of rows) {
    const year = Number(row.day.slice(0, 4));
    const total = years.get(year) ?? { amount: 0, count: 0 };
    total.amount += row.amount;
    total.count += row.count;
    years.set(year, total);
  }
  return [...years]
    .sort(([a], [b]) => a - b)
    .map(([year, total]) => ({
      year,
      amount: roundToScale(total.amount, currency),
      count: total.count,
    }));
}
