import type { PayPeriodContext } from '../../contracts';
import { type Budget, BudgetPeriodType } from '../../entities/budget.entity';
import { periodKeyAt } from '../pay-period/pay-period-dates';
import { limitAt } from './budget-limit-history';
import { computePeriodRange, localDay, parseDateOnly } from './budget-period.util';
import { type DaySpan, dayNumber, daysIn, intersect } from './left-to-spend.util';

/** One of a budget's periods that gives money to a span of days. */
export interface PlannedPart {
  /** The period, whole. */
  period: DaySpan;
  /** Its days inside the span that the budget governs. */
  part: DaySpan;
  /** The limit the period has (earlier limits and covers counted), in the budget's currency. */
  limit: number;
  /** The days of the period the budget governs: the limit is spread over these. */
  governed: DaySpan;
  governedDays: number;
}

type PlannedBudget = Pick<Budget, 'periodType' | 'startsOn' | 'endsOn'> &
  Parameters<typeof limitAt>[0];

/**
 * The budget's periods that give money to `span`, oldest first. A budget gives
 * its whole limit to the days of a period it governs: one that starts on the
 * 20th gives its month all of it, as its card on the Budgets page does, and a
 * yearly one gives a month only its days' share. The dashboard's "Left in your
 * budgets" and the Budget vs Actual report both plan with this.
 */
export function plannedParts(
  budget: PlannedBudget,
  span: DaySpan,
  payPeriod?: PayPeriodContext | null,
): PlannedPart[] {
  const parts: PlannedPart[] = [];
  const window = { from: budget.startsOn, to: budget.endsOn };
  let range = computePeriodRange(budget.periodType, parseDateOnly(span.from), payPeriod);
  const last = dayNumber(span.to);
  // A period running into year 10000 has no end (no month name after December 9999): stop there.
  while (dayNumber(localDay(range.start)) <= last && Number.isFinite(range.end.getTime())) {
    const period = { from: localDay(range.start), to: localDay(range.end) };
    const governed = intersect(period, window);
    const part = governed ? intersect(governed, span) : null;
    if (governed && part) {
      parts.push({
        period,
        part,
        limit: limitAt(budget, range.end),
        governed,
        governedDays: daysIn(governed),
      });
    }
    range = periodAround(budget, range.end, 1, payPeriod);
  }
  return parts;
}

/**
 * A workspace month is named by a key with a four-digit year, and the one after
 * December 9999 has none: from here the plan goes period by period, as
 * `plannedParts` does, and ends where it does (at the last period with an end,
 * as the dashboard's tile has no December 9999 either).
 */
const LAST_KEYED_DAY = dayNumber('9999-11-30');

/**
 * What `plannedParts` adds up to over `span`, without a step per period: a run
 * of whole periods under one limit counts as their number times it. The limit
 * a period has changes only after a replaced limit's last day and on a period
 * that received or gave money, so the steps are a few per change, however far
 * away the span ends.
 */
export function plannedTotal(
  budget: PlannedBudget,
  span: DaySpan,
  payPeriod?: PayPeriodContext | null,
): number {
  const days = intersect(span, { from: budget.startsOn, to: budget.endsOn });
  if (!days) return 0;
  const listed = <T>(list: T[] | undefined): T[] => (Array.isArray(list) ? list : []);
  const changes = listed(budget.limitHistory).map(change => dayNumber(change.until));
  const moves = listed(budget.periodMoves).map(move => dayNumber(move.end));
  const last = dayNumber(days.to);
  let total = 0;
  let range = computePeriodRange(budget.periodType, parseDateOnly(days.from), payPeriod);
  // A period running into year 10000 has no end (no month name after December 9999): stop there.
  while (dayNumber(localDay(range.start)) <= last && Number.isFinite(range.end.getTime())) {
    const start = dayNumber(localDay(range.start));
    const end = dayNumber(localDay(range.end));
    const limit = limitAt(budget, range.end);
    // Whole periods to the day before the next change or move, all under this limit.
    const until = Math.min(
      last,
      LAST_KEYED_DAY,
      ...[...changes, ...moves].filter(day => day > end).map(day => day - 1),
    );
    if (start >= dayNumber(days.from) && end <= until && !moves.includes(end)) {
      let final = computePeriodRange(budget.periodType, fromDayNumber(until), payPeriod);
      if (dayNumber(localDay(final.end)) > until)
        final = periodAround(budget, final.start, -1, payPeriod);
      total += limit * (periodsBetween(budget, range.start, final.start, payPeriod) + 1);
      range = periodAround(budget, final.end, 1, payPeriod);
      continue;
    }
    const period = { from: localDay(range.start), to: localDay(range.end) };
    const governed = intersect(period, { from: budget.startsOn, to: budget.endsOn });
    if (governed) total += (limit * daysIn(intersect(governed, days))) / daysIn(governed);
    range = periodAround(budget, range.end, 1, payPeriod);
  }
  return total;
}

/** The period of the day `step` days from `day` (1: the one after a period's end). */
function periodAround(
  budget: PlannedBudget,
  day: Date,
  step: number,
  payPeriod?: PayPeriodContext | null,
) {
  const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + step);
  return computePeriodRange(budget.periodType, next, payPeriod);
}

/** A day number as a local date. */
function fromDayNumber(day: number): Date {
  const utc = new Date(day * 86_400_000);
  return new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate());
}

/** Periods from the one starting on `from` to the one starting on `to`, not counting the first. */
function periodsBetween(
  budget: PlannedBudget,
  from: Date,
  to: Date,
  payPeriod?: PayPeriodContext | null,
): number {
  if (budget.periodType === BudgetPeriodType.WEEKLY) {
    return (dayNumber(localDay(to)) - dayNumber(localDay(from))) / 7;
  }
  // A month is named by a "YYYY-MM" key, one a month (the year may run past 9999);
  // only a monthly budget follows the workspace's own month.
  const context = budget.periodType === BudgetPeriodType.MONTHLY ? payPeriod : null;
  const month = (date: Date) => {
    const [year, number] = periodKeyAt(context, date).split('-').map(Number);
    return year * 12 + number;
  };
  const months = month(to) - month(from);
  if (budget.periodType === BudgetPeriodType.QUARTERLY) return months / 3;
  if (budget.periodType === BudgetPeriodType.ANNUAL) return months / 12;
  return months;
}
