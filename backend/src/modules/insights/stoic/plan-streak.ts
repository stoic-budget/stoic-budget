import type { StoicMonth } from '../../budgets/stoic/stoic-ledger.service';
import { leisureOverPlan, sumTotals } from './plan-basis';

/** A month with a plan and spending: the only kind that can be called within or over it. */
export const judgeable = (month: StoicMonth) =>
  sumTotals(month.intended) > 0 && sumTotals(month.actual) > 0;

export const withinPlan = (month: StoicMonth) =>
  sumTotals(month.actual) <= sumTotals(month.intended) &&
  !leisureOverPlan(month) &&
  month.overBudgetCategoryIds.length === 0;

/** How many months, newest first, satisfy `test` without a break. */
export const streak = (months: StoicMonth[], test: (month: StoicMonth) => boolean) => {
  let count = 0;
  for (const month of months) {
    if (!(judgeable(month) && test(month))) {
      break;
    }
    count += 1;
  }
  return count;
};

/**
 * Months in a row, newest first, that ended within the plan. The running month is left out:
 * it is not over yet, so it can neither extend nor break the run.
 */
export const planStreak = (months: StoicMonth[]) => streak(months.slice(1), withinPlan);
