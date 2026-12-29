import { roundToScale } from '../../common/utils/money.util';
import type { Habit } from '../../contracts';
import { daysBetween } from '../tags/tag-rhythm.util';

/** One habit's spending on one day, already in the workspace currency. */
export interface HabitDayRow {
  tagId: string;
  day: string;
  amount: number;
}

/** The tag and month (`<tagId> YYYY-MM`) holding a row left out for want of a rate. */
export const leftOutKey = (tagId: string, day: string): string => `${tagId} ${day.slice(0, 7)}`;

/** `missing` for a habit's card, when a currency had no rate. */
function missingOf(gaps: ReadonlyMap<string, string> | undefined): Pick<Habit, 'missing'> {
  if (!gaps?.size) return {};
  return {
    missing: [...gaps]
      .map(([currency, firstDay]) => ({ currency, firstDay }))
      .sort((a, b) => a.currency.localeCompare(b.currency)),
  };
}

/** `YYYY-MM` shifted by `by` months. */
export function shiftMonth(month: string, by: number): string {
  const [year, index] = month.split('-').map(Number);
  return new Date(Date.UTC(year, index - 1 + by, 1)).toISOString().slice(0, 7);
}

/** The last day of a `YYYY-MM`. */
export function lastDayOf(month: string): string {
  return new Date(Date.UTC(...(month.split('-').map(Number) as [number, number]), 0))
    .toISOString()
    .slice(0, 10);
}

/**
 * The days a habit's figures need: the twelve months before `month` for the
 * average, and `month` itself.
 */
export function overviewRange(month: string): { from: string; to: string } {
  return { from: `${shiftMonth(month, -12)}-01`, to: lastDayOf(month) };
}

/**
 * Each habit's card: `month` against the average of the twelve months before
 * it (a quiet month is a zero), the twelve months up to `month`, and the days
 * since it was last bought, counted to today, or to the month's last day for
 * a month that is over.
 */
export function habitOverview(input: {
  habits: ReadonlyArray<{ id: string; name: string; icon: string | null }>;
  rows: readonly HabitDayRow[];
  lastDates: ReadonlyMap<string, string>;
  payees: ReadonlyMap<string, Array<{ id: string; name: string }>>;
  month: string;
  today: string;
  currency: string;
  leftOut?: ReadonlySet<string>;
  /** Per habit, the earliest day each currency without a rate was asked for. */
  gaps?: ReadonlyMap<string, ReadonlyMap<string, string>>;
}): Habit[] {
  const { month, today } = input;
  // To the workspace currency's own scale: thousandths for a three-decimal one.
  const money = (value: number) => roundToScale(value, input.currency);
  const reference = lastDayOf(month) < today ? lastDayOf(month) : today;
  const byMonth = new Map<string, number>();
  for (const row of input.rows) {
    const key = `${row.tagId} ${row.day.slice(0, 7)}`;
    byMonth.set(key, (byMonth.get(key) ?? 0) + row.amount);
  }
  const spent = (tagId: string, at: string) => byMonth.get(`${tagId} ${at}`) ?? 0;
  const unknown = (tagId: string, at: string) => input.leftOut?.has(`${tagId} ${at}`) === true;
  const shown = Array.from({ length: 12 }, (_, index) => shiftMonth(month, index - 11));
  const before = Array.from({ length: 12 }, (_, index) => shiftMonth(month, index - 12));

  return input.habits.map(habit => {
    const lastDate = input.lastDates.get(habit.id) ?? null;
    return {
      id: habit.id,
      name: habit.name,
      icon: habit.icon,
      currency: input.currency,
      thisMonth: unknown(habit.id, month) ? null : money(spent(habit.id, month)),
      averageMonth: before.some(at => unknown(habit.id, at))
        ? null
        : money(before.reduce((sum, at) => sum + spent(habit.id, at), 0) / 12),
      lastDate,
      daysSince: lastDate ? Math.max(daysBetween(lastDate, reference), 0) : null,
      months: shown.map(at => ({
        month: at,
        amount: unknown(habit.id, at) ? null : money(spent(habit.id, at)),
      })),
      ...missingOf(input.gaps?.get(habit.id)),
      payees: input.payees.get(habit.id) ?? [],
    };
  });
}
