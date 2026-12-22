import type { Budget, BudgetLimitChange } from '../../entities/budget.entity';
import { parseDateOnly } from './budget-period.util';
import type { PastPeriod } from './budget-rollover.util';
import { dayNumber } from './left-to-spend.util';

/** A day as `YYYY-MM-DD` in local time, as budget periods are counted. */
function dayOf(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * The limit a period ended under: the oldest limit replaced after its last
 * day, else the current one. Rollover counts each past period at its own
 * limit, so raising the limit today does not make every past month look
 * underspent (nor lowering it overspent).
 */
export function limitAt(budget: LimitSource, end: Date): number {
  const last = dayOf(end);
  const history = Array.isArray(budget.limitHistory) ? budget.limitHistory : [];
  // As numbers: a period ending in year 10000 would sort before a change in 2026 as text.
  const replaced = [...history]
    .sort((a, b) => dayNumber(a.until) - dayNumber(b.until))
    .find(change => dayNumber(change.until) > dayNumber(last));
  return (replaced ? Number(replaced.amount) : Number(budget.limitAmount)) + movedAt(budget, last);
}

/** What the budget's limit and history say, plus the moves a period may carry. */
type LimitSource = Pick<Budget, 'limitAmount' | 'limitHistory'> &
  Partial<Pick<Budget, 'periodMoves'>>;

/** Net money moved into the period ending on `last` (`YYYY-MM-DD`): plus received, minus given. */
export function movedAt(budget: Partial<Pick<Budget, 'periodMoves'>>, last: string): number {
  const moves = Array.isArray(budget.periodMoves) ? budget.periodMoves : [];
  return moves
    .filter(move => move.end === last)
    .reduce((sum, move) => sum + Number(move.amount), 0);
}

/**
 * The history to store when an update changes the limit: the old limit, up to
 * today. Nothing is assigned when the limit stays; a new currency starts over.
 */
export function limitHistoryAfter(
  budget: Pick<Budget, 'limitAmount' | 'limitHistory' | 'currency'>,
  update: { limitAmount?: number | string | null; currency?: string | null },
  today = new Date(),
): Partial<Pick<Budget, 'limitHistory' | 'periodMoves'>> {
  // Old limits are amounts in the old currency, and spending is converted into
  // the new one: in another currency the past counts at the current limit, as
  // before there was a history.
  if (update.currency && update.currency.toUpperCase() !== budget.currency.toUpperCase()) {
    return { limitHistory: [], periodMoves: [] };
  }
  if (update.limitAmount == null || Number(update.limitAmount) === Number(budget.limitAmount)) {
    return {};
  }
  const change: BudgetLimitChange = { until: dayOf(today), amount: Number(budget.limitAmount) };
  return { limitHistory: [...(budget.limitHistory ?? []), change] };
}

/**
 * Each settled period's spending (rows in the budget's currency) and the limit it had.
 * `periods` are oldest first and do not overlap, as previousPeriods gives them: the rows
 * are sorted once and dealt out in a single pass, so a long history stays linear.
 */
export function pastPeriods(
  budget: LimitSource,
  periods: Array<{ start: Date; end: Date }>,
  rows: Array<{ date: string | Date; value: number | null }>,
): Array<PastPeriod & { end: Date }> {
  const days = rows
    .filter(row => row.value !== null)
    .map(row => ({ at: parseDateOnly(row.date).getTime(), value: row.value as number }))
    .sort((a, b) => a.at - b.at);
  const gaps = rows.filter(row => row.value === null).map(row => parseDateOnly(row.date).getTime());
  let next = 0;
  return periods.map(period => {
    while (next < days.length && days[next].at < period.start.getTime()) next++;
    let spent = 0;
    while (next < days.length && days[next].at <= period.end.getTime()) {
      spent += days[next].value;
      next++;
    }
    // At least zero, as the period's own figure is: refunds never carry over as spending.
    const unrated = gaps.some(at => at >= period.start.getTime() && at <= period.end.getTime());
    return {
      limit: limitAt(budget, period.end),
      spent: Math.max(0, spent),
      end: period.end,
      unrated,
    };
  });
}
