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
 * the total still adds up. A node holding a row with no rate is `incomplete`
 * and has no figure.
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
  const unratedCategories = new Set<string>();
  for (const row of categoryRows) {
    if (!wanted.has(row.categoryId)) {
      continue;
    }
    if (isLeftOut(convert, row)) unratedCategories.add(row.categoryId);
    totals.set(
      row.categoryId,
      (totals.get(row.categoryId) ?? 0) +
        convertRows(convert, { ...row, amount: row.total }, currency),
    );
  }

  const merchantsByCategory = new Map<string, Map<string, number | null>>();
  for (const row of merchantRows) {
    if (!(wanted.has(row.categoryId) && row.merchant)) {
      continue;
    }
    const bucket = merchantsByCategory.get(row.categoryId) ?? new Map<string, number | null>();
    const sum = bucket.has(row.merchant) ? (bucket.get(row.merchant) ?? null) : 0;
    const amount = convertRows(convert, { ...row, amount: row.total }, currency);
    bucket.set(row.merchant, sum === null || isLeftOut(convert, row) ? null : sum + amount);
    merchantsByCategory.set(row.categoryId, bucket);
  }

  return [...totals.entries()]
    .filter(([categoryId, amount]) => amount > 0 || unratedCategories.has(categoryId))
    .sort(([, a], [, b]) => b - a)
    .map(([categoryId, amount]) => {
      const nodeId = `category:${categoryId}`;
      const isBudgetCategory = categoryId === budget.categoryId;
      const unrated = unratedCategories.has(categoryId);
      return {
        node: {
          id: nodeId,
          kind: 'category' as const,
          name: categoryNames.get(categoryId) ?? budget.category?.name ?? budget.name,
          planned: null,
          actual: unrated ? null : roundToScale(amount),
          color: isBudgetCategory ? (budget.category?.color ?? null) : null,
          ...(unrated ? { incomplete: true } : {}),
        },
        merchants: buildMerchantNodes(categoryId, merchantsByCategory.get(categoryId) ?? new Map()),
      };
    });
}

function buildMerchantNodes(
  categoryId: string,
  totals: Map<string, number | null>,
): GoalFlowNode[] {
  const rated: Array<{ merchant: string; amount: number }> = [];
  // First, so that the cut below never rolls an unrated merchant away.
  const sorted: Array<readonly [string, number | null]> = [];
  for (const [merchant, amount] of totals) {
    if (amount === null) sorted.push([merchant, null]);
    else rated.push({ merchant, amount });
  }
  // A refund at one merchant lowers the biggest ones, so the nodes add up to the category.
  sorted.push(
    ...netRefunds(rated)
      .sort((a, b) => b.amount - a.amount)
      .map(({ merchant, amount }) => [merchant, amount] as const),
  );
  const figure = (amount: number | null) =>
    amount === null ? { actual: null, incomplete: true } : { actual: roundToScale(amount) };

  const head = sorted.slice(0, MERCHANTS_PER_CATEGORY).map(([merchant, amount]) => ({
    id: `merchant:${categoryId}:${merchant}`,
    kind: 'merchant' as const,
    name: merchant,
    planned: null,
    ...figure(amount),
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
      ...figure(
        tail.some(([, amount]) => amount === null)
          ? null
          : tail.reduce((sum, [, amount]) => sum + (amount ?? 0), 0),
      ),
      color: null,
      mergedCount: tail.length,
    },
  ];
}

/** Whether the row holds money in a currency the converter left out. */
function isLeftOut(convert: DayConvert, row: DayRow<'total'>): boolean {
  return wasLeftOut(
    convert,
    { amount: row.total, currency: row.currency },
    convert(row.total, row.currency, row.day),
  );
}

/** Whether any of these rows, in the given categories, holds money in a currency the converter left out. */
export function spendLeftOut(
  convert: DayConvert,
  categoryIds: readonly string[],
  rows: Array<DayRow<'categoryId' | 'total'>>,
): boolean {
  const wanted = new Set(categoryIds);
  return rows.some(row => wanted.has(row.categoryId) && isLeftOut(convert, row));
}

/** The cash of the month in one figure, null while an entry has no rate. */
export function cashTotal(convert: DayConvert, rows: Array<DayRow<'total'>>): number | null {
  let sum = 0;
  let unknown = false;
  for (const row of rows) {
    if (isLeftOut(convert, row)) unknown = true;
    sum += convert(row.total, row.currency, row.day);
  }
  return unknown ? null : roundToScale(sum);
}
