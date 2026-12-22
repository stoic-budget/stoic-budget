import { formatDay } from '../../contracts/money/day';
import type { Budget } from '../../entities/budget.entity';

/** An inclusive span of days, `YYYY-MM-DD`. */
export interface DaySpan {
  from: string;
  to: string;
}

/**
 * A day as a number, to compare and walk days by: as text, "10000-01-01" sorts
 * before "9999-12-31", so a far-away window would never end.
 */
export const dayNumber = (day: string): number => {
  const [year, month, date] = day.split('-').map(Number);
  return Date.UTC(year, month - 1, date) / 86_400_000;
};

/** Days in an inclusive span; 0 when it is empty. */
export function daysIn(span: DaySpan | null): number {
  return span ? Math.max(0, dayNumber(span.to) - dayNumber(span.from) + 1) : 0;
}

/** The days two spans share, or null. A missing bound does not limit. */
export function intersect(
  a: DaySpan,
  b: { from: string | null; to: string | null },
): DaySpan | null {
  const from = b.from && dayNumber(b.from) > dayNumber(a.from) ? b.from : a.from;
  const to = b.to && dayNumber(b.to) < dayNumber(a.to) ? b.to : a.to;
  return dayNumber(to) < dayNumber(from) ? null : { from, to };
}

type CountedBudget = Pick<Budget, 'id' | 'categoryId' | 'goalId'> & {
  createdAt?: Date | string | null;
  /** The days of the month it governs; without them, all of them. */
  days?: DaySpan;
};

/**
 * The budgets that plan the month's money, oldest first. A goal's budget beside
 * a standalone one, or beside an older goal's, on the same category is the same
 * money on the days both govern: it is left out when those govern each of its
 * days, and gives way to them day by day in `plannedOverDays` (one that takes
 * over on the 16th from another ended on the 15th counts on its own days). The
 * oldest wins, so the choice does not change between loads. Which budget plans
 * which day (a subcategory's budget under a parent's, two periods on one
 * category) is settled day by day in `plannedOverDays`.
 */
export function countedBudgets<B extends CountedBudget>(budgets: readonly B[]): B[] {
  const created = (b: CountedBudget) => (b.createdAt ? new Date(b.createdAt).getTime() : 0);
  const ordered = [...budgets].sort((a, b) => created(a) - created(b) || a.id.localeCompare(b.id));
  const standalone = ordered.filter(b => !b.goalId);
  const governs = (b: CountedBudget, day: string) =>
    !b.days || (dayNumber(b.days.from) <= dayNumber(day) && dayNumber(day) <= dayNumber(b.days.to));
  const kept: B[] = [];
  const hidden = (goal: CountedBudget) => {
    const before = [...standalone, ...kept].filter(b => b.categoryId === goal.categoryId);
    if (!goal.days) return before.length > 0;
    return eachDay(goal.days).every(day => before.some(b => governs(b, day)));
  };
  return ordered.filter(b => {
    if (!b.goalId) return true;
    if (hidden(b)) return false;
    kept.push(b);
    return true;
  });
}

/** A budget's money per day over a span of days, in the tile's currency. */
export interface DailyPlan {
  categoryId: string;
  /** A goal's budget gives way, on a day, to a standalone one on its category. */
  goalId?: string | null;
  /** `carryIn`: rollover money brought into the month, counted whole on the span's first day. */
  spans: Array<DaySpan & { perDay: number; carryIn?: number }>;
}

/** Every day of a span, `YYYY-MM-DD`. */
function eachDay(span: DaySpan): string[] {
  const days: string[] = [];
  // Walked by day number: only days up to the last are formatted.
  for (let day = dayNumber(span.from); day <= dayNumber(span.to); day++) {
    days.push(formatDay(new Date(day * 86_400_000)));
  }
  return days;
}

/**
 * The month's plan, summed day by day so no money is planned twice. On each
 * day only the budgets governing it count; a budget whose category lies under
 * another budget's that governs the same day is part of that one (a parent
 * budget that ends on the 10th leaves its child the rest of the month); and
 * of several budgets on one category (a monthly and a weekly one) the
 * stricter, smaller day's money counts, a standalone budget's before a
 * goal's and an older goal's before a newer one whatever their money (`plans`
 * oldest first, as `countedBudgets` gives them). A budget's carry-in counts on the
 * first day of the span that brings it, with that budget's day.
 */
export function plannedOverDays(
  plans: readonly DailyPlan[],
  month: DaySpan,
  parentOf: ReadonlyMap<string, string | null>,
): number {
  let total = 0;
  for (const day of eachDay(month)) {
    const present = plans
      .map((plan, index) => ({
        index,
        categoryId: plan.categoryId,
        goalId: plan.goalId,
        span: plan.spans.find(span => span.from <= day && day <= span.to),
      }))
      .filter(entry => entry.span);
    // On a day a standalone or an older goal's budget on its category governs, a goal's is the same money.
    const governing = present.filter(
      entry =>
        !entry.goalId ||
        !present.some(
          other =>
            other.categoryId === entry.categoryId && (!other.goalId || other.index < entry.index),
        ),
    );
    const strictest = new Map<string, { perDay: number; carryIn: number }>();
    for (const { categoryId, span } of governing) {
      const inside = governing.some(
        other => other.categoryId !== categoryId && isUnder(categoryId, other.categoryId, parentOf),
      );
      if (inside || !span) continue;
      const entry = { perDay: span.perDay, carryIn: span.from === day ? (span.carryIn ?? 0) : 0 };
      const kept = strictest.get(categoryId);
      if (!kept || entry.perDay < kept.perDay) strictest.set(categoryId, entry);
    }
    for (const { perDay, carryIn } of strictest.values()) total += perDay + carryIn;
  }
  return total;
}

/** Whether a category is the budget's own or lies anywhere under it. */
export function isUnder(
  categoryId: string,
  budgetCategoryId: string,
  parentOf: ReadonlyMap<string, string | null>,
): boolean {
  const seen = new Set<string>();
  let cursor: string | null | undefined = categoryId;
  while (cursor && !seen.has(cursor)) {
    if (cursor === budgetCategoryId) return true;
    seen.add(cursor);
    cursor = parentOf.get(cursor);
  }
  return false;
}
