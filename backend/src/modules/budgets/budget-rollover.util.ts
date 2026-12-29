import { roundToScale } from '../../common/utils/money.util';
import { BudgetRolloverMode } from '../../entities/budget.entity';

/** A settled period: what was spent, and the limit it had. */
/** `unrated`: a row in it has no rate, so `spent` is a smaller sum and everything carried from it is unknown. */
export type PastPeriod = { spent: number; limit: number; unrated?: boolean };

/**
 * How much a period has to spend once the previous periods are settled.
 *
 * Periods are walked oldest to newest. In `carry` the leftover (or overspend)
 * of one period moves whole into the next. In `refill` the leftover tops the
 * budget back up to the limit and never above it, while an overspend still
 * dents the next period. `none` ignores history.
 */
export function resolveAvailable(
  limit: number,
  mode: BudgetRolloverMode | undefined,
  previous: PastPeriod[],
  carriedIn = 0,
  /** The budget's currency: the amounts are rounded in its own digits, fils for KWD (#2124). */
  currency?: string,
): { carriedAmount: number | null; availableAmount: number | null } {
  if (!mode || mode === BudgetRolloverMode.NONE) {
    return { carriedAmount: 0, availableAmount: limit };
  }
  // One settled period with a row that has no rate leaves what it handed on unknown.
  if (previous.some(period => period.unrated))
    return { carriedAmount: null, availableAmount: null };
  let carried = carriedIn;
  for (const period of previous) {
    carried = carryAfter(mode, carried, period);
  }
  const availableAmount = availableWith(limit, mode, carried);
  return {
    carriedAmount: roundToScale(availableAmount - limit, currency),
    availableAmount: roundToScale(availableAmount, currency),
  };
}

/**
 * `resolveAvailable` for a budget's current period, in the budget's own currency.
 * It keeps the call in budgets.service.ts on one line: that file is over the
 * size limit and must not grow.
 */
export function availableFor(
  budget: { rolloverMode?: BudgetRolloverMode; currency: string },
  limit: number,
  previous: PastPeriod[],
): { carriedAmount: number | null; availableAmount: number | null } {
  return resolveAvailable(limit, budget.rolloverMode, previous, 0, budget.currency);
}

/**
 * What one settled period hands the next: what it had (at the limit it had then,
 * not today's) less what it spent. `carriedIn` on resolveAvailable picks up from here.
 */
export function carryAfter(mode: BudgetRolloverMode, carried: number, period: PastPeriod): number {
  return availableWith(period.limit, mode, carried) - period.spent;
}

function availableWith(limit: number, mode: BudgetRolloverMode, carried: number): number {
  const raw = limit + carried;
  return mode === BudgetRolloverMode.REFILL ? Math.min(limit, raw) : raw;
}

/** Used it all and more: a percentage that can pass 100, or 0 when nothing is available. Null when either side is unknown. */
export function percentOf(spent: number | null, available: number | null): number | null {
  if (spent === null || available === null) return null;
  if (available > 0) return roundToScale((spent / available) * 100);
  return spent > 0 ? 100 : 0;
}
