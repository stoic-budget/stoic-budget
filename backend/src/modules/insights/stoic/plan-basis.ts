import { StoicClass } from '../../../entities/category.entity';
import { InsightType } from '../../../entities/insight.entity';
import type { StoicMonth, StoicTotals } from '../../budgets/stoic/stoic-ledger.service';
import { isUncategorizedName } from '../../categories/uncategorized-category';
import type { StoicSignal } from './stoic-signals';

/** Points of spending share between what was planned for a class and what it got. */
export const INTENT_GAP_POINTS = 10;
/** Share of spending outside every budget before the plan is called partial. */
const UNBUDGETED_SHARE = 0.35;

export const sumTotals = (totals: StoicTotals) =>
  Object.values(totals).reduce((sum, v) => sum + v, 0);

export const share = (totals: StoicTotals, stoicClass: StoicClass) => {
  const total = sumTotals(totals);
  return total > 0 ? (totals[stoicClass] / total) * 100 : 0;
};

export const pct = (value: number) => Math.round(value);
export const money = (value: number) => Math.round(value);

export const classGap = (month: StoicMonth, stoicClass: StoicClass) =>
  share(month.actual, stoicClass) - share(month.intended, stoicClass);

/**
 * The month without the spending that has no limit. A plan is only what has a limit, so rent
 * nobody budgeted is not money spent past it.
 */
export function budgetedSpending(
  month: StoicMonth,
  classOf: Map<string, StoicClass | null>,
): StoicMonth {
  const actual = { ...month.actual };
  for (const [categoryId, amount] of Object.entries(month.spentByCategory)) {
    if (!(categoryId in month.limitByCategory)) {
      actual[classOf.get(categoryId) ?? 'unclassified'] -= amount;
    }
  }
  return { ...month, actual };
}

/** Necessities or work taking a bigger share than the plan gave them. */
export function classGapSignals(reference: StoicMonth): StoicSignal[] {
  const signals: StoicSignal[] = [];
  for (const [stoicClass, key, priority] of [
    [StoicClass.NECESSITY, 'stoic.necessity_over_plan', 40],
    [StoicClass.WORK, 'stoic.work_over_plan', 35],
  ] as const) {
    // With nothing planned for the class, the gap is just unbudgeted spending,
    // which unbudgeted_share already names.
    if (
      reference.intended[stoicClass] > 0 &&
      classGap(reference, stoicClass) >= INTENT_GAP_POINTS
    ) {
      signals.push({
        key,
        type: InsightType.STOIC_INTENT_GAP,
        priority,
        params: {
          planned: pct(share(reference.intended, stoicClass)),
          actual: pct(share(reference.actual, stoicClass)),
        },
        data: { stoicClass },
      });
    }
  }

  return signals;
}

/** Spending no budget watches, once it is a large part of the month. */
export function unbudgetedSignal(
  reference: StoicMonth,
  spent: number,
  nameOf: Map<string, string>,
): StoicSignal[] {
  const outside = Object.entries(reference.spentByCategory)
    .filter(([categoryId]) => !(categoryId in reference.limitByCategory))
    .sort((a, b) => b[1] - a[1]);
  const unbudgeted = outside.reduce((sum, [, amount]) => sum + amount, 0);
  // The card opens the form for the largest of it, the one a limit would help most.
  const largest = outside.find(([categoryId]) => !isUncategorizedName(nameOf.get(categoryId)));
  if (spent > 0 && unbudgeted / spent >= UNBUDGETED_SHARE) {
    return [
      {
        key: 'stoic.unbudgeted_share',
        type: InsightType.STOIC_PLAN,
        priority: 25,
        params: { percent: pct((unbudgeted / spent) * 100), unbudgetedAmount: money(unbudgeted) },
        data: largest ? { newBudgetCategoryId: largest[0] } : undefined,
      },
    ];
  }

  return [];
}
