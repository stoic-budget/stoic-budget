import type { PayPeriodContext } from '../../contracts';
import type { Budget } from '../../entities/budget.entity';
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
  while (dayNumber(localDay(range.start)) <= last) {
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
    const next = range.end;
    range = computePeriodRange(
      budget.periodType,
      new Date(next.getFullYear(), next.getMonth(), next.getDate() + 1),
      payPeriod,
    );
  }
  return parts;
}
