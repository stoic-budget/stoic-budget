import { StoicClass } from '../../../entities/category.entity';
import { InsightType } from '../../../entities/insight.entity';
import type {
  StoicBalance,
  StoicCategory,
  StoicMonth,
  StoicTotals,
} from '../../budgets/stoic/stoic-ledger.service';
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

/** A budget on a category watches its subcategories too, as the Budgets page counts them. */
function watched(month: StoicMonth, categories: StoicCategory[]) {
  const parentOf = new Map(categories.map(category => [category.id, category.parentId]));
  return (categoryId: string) => {
    const seen = new Set<string>();
    for (let id: string | null | undefined = categoryId; id && !seen.has(id); ) {
      if (id in month.limitByCategory) {
        return true;
      }
      seen.add(id);
      id = parentOf.get(id);
    }
    return false;
  };
}

/** The month without the unbudgeted spending of the classes `keep` does not name. */
function onlyWatched(
  month: StoicMonth,
  categories: StoicCategory[],
  keep: StoicClass[],
): StoicMonth {
  const classOf = new Map(categories.map(category => [category.id, category.stoicClass]));
  const isWatched = watched(month, categories);
  const actual = { ...month.actual };
  for (const [categoryId, amount] of Object.entries(month.spentByCategory)) {
    const stoicClass = classOf.get(categoryId);
    if (!(isWatched(categoryId) || (stoicClass && keep.includes(stoicClass)))) {
      actual[stoicClass ?? 'unclassified'] -= amount;
    }
  }
  return { ...month, actual };
}

/** What can be held against the plan's total: only money a limit watches. */
export const budgetedSpending = (month: StoicMonth, categories: StoicCategory[]) =>
  onlyWatched(month, categories, []);

/**
 * What the classes are judged on. Rent nobody budgeted must not crowd out the other shares, but
 * leisure and virtue are what the person did, with a limit or without.
 */
export const judgedSpending = (month: StoicMonth, categories: StoicCategory[]) =>
  onlyWatched(month, categories, [StoicClass.LEISURE, StoicClass.VIRTUE]);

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
      // A larger share is no overrun while the class stays within its own money.
      reference.actual[stoicClass] > reference.intended[stoicClass] &&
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
  categories: StoicCategory[],
): StoicSignal[] {
  const isWatched = watched(reference, categories);
  const outside = Object.entries(reference.spentByCategory)
    .filter(([categoryId]) => !isWatched(categoryId))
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

/**
 * A budget that has had a limit and no spending for two finished months or more. A budget on a
 * category is spent from its subcategories too, as the Budgets page counts it.
 */
export function unusedBudgets(balance: StoicBalance, nameOf: Map<string, string>): StoicSignal[] {
  const closed = balance.months.filter(month => month.monthsAgo > 0);
  const parentOf = new Map(balance.categories.map(category => [category.id, category.parentId]));
  const isUnder = (categoryId: string, budgetId: string) => {
    const seen = new Set<string>();
    let id: string | null | undefined = categoryId;
    while (id && !seen.has(id)) {
      if (id === budgetId) {
        return true;
      }
      seen.add(id);
      id = parentOf.get(id);
    }
    return false;
  };
  const spentUnder = (month: StoicMonth, budgetId: string) =>
    Object.entries(month.spentByCategory)
      .filter(([categoryId]) => isUnder(categoryId, budgetId))
      .reduce((sum, [, amount]) => sum + amount, 0);
  const idle = Object.keys(closed[0]?.limitByCategory ?? {})
    .map(categoryId => ({
      categoryId,
      months: streakWhere(
        closed,
        month => categoryId in month.limitByCategory && spentUnder(month, categoryId) === 0,
      ),
    }))
    .filter(item => item.months >= 2)
    .sort((a, b) => b.months - a.months)[0];

  return idle
    ? [
        {
          key: 'stoic.budget_unused',
          type: InsightType.STOIC_PLAN,
          priority: 20,
          params: { category: nameOf.get(idle.categoryId) ?? '', months: idle.months },
          data: { categoryId: idle.categoryId },
          subject: idle.categoryId,
        },
      ]
    : [];
}

export function leisureCategories(month: StoicMonth, classOf: Map<string, StoicClass | null>) {
  return Object.entries(month.spentByCategory)
    .filter(([categoryId, amount]) => amount > 0 && classOf.get(categoryId) === StoicClass.LEISURE)
    .sort((a, b) => b[1] - a[1]);
}

/** How many months, newest first, pass `test` without a break. */
export function streakWhere(months: StoicMonth[], test: (month: StoicMonth) => boolean) {
  let count = 0;
  for (const month of months) {
    if (!test(month)) {
      break;
    }
    count += 1;
  }
  return count;
}

// Over or under only when the share and the money both say so.
export const leisureOverPlan = (month: StoicMonth) =>
  month.actual[StoicClass.LEISURE] > month.intended[StoicClass.LEISURE] &&
  classGap(month, StoicClass.LEISURE) >= INTENT_GAP_POINTS;

export const virtueUnderPlan = (month: StoicMonth) => {
  const planned = share(month.intended, StoicClass.VIRTUE);
  const short = month.actual[StoicClass.VIRTUE] < month.intended[StoicClass.VIRTUE];
  return short && share(month.actual, StoicClass.VIRTUE) < planned / 2;
};
