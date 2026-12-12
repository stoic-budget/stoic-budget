import { roundToScale } from '../../common/utils/money.util';
import type { DashboardTopCategory } from '../../contracts';

/** How many individual categories the donut shows before folding the rest into "Other". */
const TOP_CATEGORIES_LIMIT = 8;
/** Neutral swatch for categories with no color set and for the "Other" bucket. */
export const OTHER_CATEGORY_COLOR = '#898781';

/** The largest categories with their share of the total, the rest folded into "Other". */
export function foldTopCategories(
  rows: Array<Omit<DashboardTopCategory, 'percent'>>,
): DashboardTopCategory[] {
  const sorted = [...rows].sort((a, b) => b.amount - a.amount);
  const total = sorted.reduce((sum, row) => sum + row.amount, 0);
  if (total <= 0) {
    return [];
  }

  const top = sorted.slice(0, TOP_CATEGORIES_LIMIT);
  const rest = sorted.slice(TOP_CATEGORIES_LIMIT);

  const withPercent: DashboardTopCategory[] = top.map(row => ({
    ...row,
    percent: roundToScale((row.amount / total) * 100),
  }));

  if (rest.length > 0) {
    const otherAmount = rest.reduce((sum, row) => sum + row.amount, 0);
    const otherCount = rest.reduce((sum, row) => sum + row.count, 0);
    // Absorbing the rounding remainder here (rather than computing this
    // bucket's percent from its own amount) guarantees the displayed
    // percentages always sum to exactly 100.
    const otherPercent = roundToScale(100 - withPercent.reduce((sum, row) => sum + row.percent, 0));
    withPercent.push({
      id: null,
      name: null,
      isOther: true,
      color: OTHER_CATEGORY_COLOR,
      icon: null,
      amount: otherAmount,
      count: otherCount,
      percent: otherPercent,
    });
  }

  return withPercent;
}
