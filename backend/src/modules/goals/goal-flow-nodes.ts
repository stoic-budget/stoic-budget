import { roundToScale } from '../../common/utils/money.util';
import { netRefunds } from '../../common/utils/net-refunds.util';
import type { GoalFlowNode } from '../../contracts';
import type { Budget } from '../../entities/budget.entity';
import {
  convertRows,
  type DayConvert,
  type DayRow,
  wasLeftOut,
} from '../exchange-rates/day-converter';

type CategoryTotalRow = DayRow<'categoryId' | 'total' | 'count'>;
type MerchantTotalRow = DayRow<'categoryId' | 'total' | 'count'> & { merchant: string | null };

/**
 * How many merchants a category shows before the tail is rolled up. A sankey
 * stops being readable well before the long tail ends.
 */
export const MERCHANTS_PER_CATEGORY = 5;

/**
 * Splits one budget's spending into category nodes and their merchant leaves.
 * The tail past MERCHANTS_PER_CATEGORY collapses into a single "other" node so
 * the total still adds up.
 */
export function buildCategoryNodes(
  budget: Budget,
  categoryIds: string[],
  categoryNames: Map<string, string>,
  categoryRows: CategoryTotalRow[],
  merchantRows: MerchantTotalRow[],
  convert: DayConvert,
  currency: string,
): Array<{ node: GoalFlowNode; merchants: GoalFlowNode[] }> {
  const wanted = new Set(categoryIds);
  const totals = new Map<string, number>();
  for (const row of categoryRows) {
    if (!wanted.has(row.categoryId)) {
      continue;
    }
    totals.set(
      row.categoryId,
      (totals.get(row.categoryId) ?? 0) +
        convertRows(convert, { ...row, amount: row.total }, currency),
    );
  }

  const merchantsByCategory = new Map<string, Map<string, number>>();
  for (const row of merchantRows) {
    if (!(wanted.has(row.categoryId) && row.merchant)) {
      continue;
    }
    const bucket = merchantsByCategory.get(row.categoryId) ?? new Map<string, number>();
    const amount = convertRows(convert, { ...row, amount: row.total }, currency);
    bucket.set(row.merchant, (bucket.get(row.merchant) ?? 0) + amount);
    merchantsByCategory.set(row.categoryId, bucket);
  }

  return [...totals.entries()]
    .filter(([, amount]) => amount > 0)
    .sort(([, a], [, b]) => b - a)
    .map(([categoryId, amount]) => {
      const nodeId = `category:${categoryId}`;
      const isBudgetCategory = categoryId === budget.categoryId;
      return {
        node: {
          id: nodeId,
          kind: 'category' as const,
          name: categoryNames.get(categoryId) ?? budget.category?.name ?? budget.name,
          planned: null,
          actual: roundToScale(amount),
          color: isBudgetCategory ? (budget.category?.color ?? null) : null,
        },
        merchants: buildMerchantNodes(categoryId, merchantsByCategory.get(categoryId) ?? new Map()),
      };
    });
}

function buildMerchantNodes(categoryId: string, totals: Map<string, number>): GoalFlowNode[] {
  // A refund at one merchant lowers the biggest ones, so the nodes add up to the category.
  const sorted = netRefunds(
    [...totals.entries()].map(([merchant, amount]) => ({ merchant, amount })),
  )
    .sort((a, b) => b.amount - a.amount)
    .map(({ merchant, amount }) => [merchant, amount] as const);

  const head = sorted.slice(0, MERCHANTS_PER_CATEGORY).map(([merchant, amount]) => ({
    id: `merchant:${categoryId}:${merchant}`,
    kind: 'merchant' as const,
    name: merchant,
    planned: null,
    actual: roundToScale(amount),
    color: null,
  }));

  const tail = sorted.slice(MERCHANTS_PER_CATEGORY);
  if (tail.length === 0) {
    return head;
  }

  return [
    ...head,
    {
      id: `other:${categoryId}`,
      kind: 'other' as const,
      // Deliberately unnamed: the client labels the rollup in its own locale,
      // the way the dashboard's `isOther` category does.
      name: '',
      planned: null,
      actual: roundToScale(tail.reduce((sum, [, amount]) => sum + amount, 0)),
      color: null,
      mergedCount: tail.length,
    },
  ];
}

/** Whether any of these rows, in the given categories, holds money in a currency the converter left out. */
export function spendLeftOut(
  convert: DayConvert,
  categoryIds: readonly string[],
  rows: Array<DayRow<'categoryId' | 'total'>>,
): boolean {
  const wanted = new Set(categoryIds);
  return rows.some(
    row =>
      wanted.has(row.categoryId) &&
      wasLeftOut(
        convert,
        { amount: row.total, currency: row.currency },
        convert(row.total, row.currency, row.day),
      ),
  );
}
