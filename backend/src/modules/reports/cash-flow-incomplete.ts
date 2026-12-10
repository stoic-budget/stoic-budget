import { wasLeftOut } from '../exchange-rates/day-converter';
import type { CashFlowCategory, CashFlowMap, CategoryNode } from './cash-flow-map.util';
import { isNettedRefund } from './refund.util';

interface LeftOutRow {
  amount: number;
  currency: string;
  date: string;
  type: 'income' | 'expense';
  categoryId: string | null;
  isTransfer: boolean;
}

/**
 * The categories (and subcategories) holding spending in a currency the converter had no rate
 * for on its day. The map's rows drop such a row, so its category shows only the part that has
 * a rate: it is marked `incomplete`, and a category made only of such rows is added with 0.
 */
export function markIncomplete(
  categories: CashFlowCategory[],
  rows: readonly LeftOutRow[],
  nodes: readonly CategoryNode[],
  converter: {
    missing: readonly string[];
    convert: (amount: number, currency: string, date: string) => number;
  },
  /** The name of spending that has no category. */
  uncategorised: string,
): Array<CashFlowCategory & { incomplete?: true }> {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const rootOf = (id: string | null): string => {
    let current = id ? byId.get(id) : undefined;
    for (let guard = 0; current?.parentId && guard < 10; guard += 1) {
      const parent = byId.get(current.parentId);
      if (!parent) break;
      current = parent;
    }
    return current?.id ?? '__none__';
  };
  const roots = new Set<string>();
  const leaves = new Set<string>();
  for (const row of rows) {
    // A refund lowers its category: one with no rate leaves the amount too high.
    const refund = isNettedRefund(row, true, id => byId.get(id)?.isExpenseCategory === true);
    if (row.isTransfer || (row.type !== 'expense' && !refund)) continue;
    const converted = converter.convert(row.amount, row.currency, row.date);
    if (!wasLeftOut(converter, row, converted)) continue;
    roots.add(rootOf(row.categoryId));
    leaves.add(row.categoryId ?? '__none__');
  }
  const marked = categories.map(category => ({
    ...category,
    ...(roots.has(category.id) ? { incomplete: true as const } : {}),
    children: category.children.map(child => ({
      ...child,
      ...(leaves.has(child.id) ? { incomplete: true as const } : {}),
    })),
  }));
  const shown = new Set(categories.map(category => category.id));
  for (const id of roots) {
    if (shown.has(id)) continue;
    marked.push({
      id,
      name: byId.get(id)?.name ?? uncategorised,
      amount: 0,
      previousAmount: null,
      children: [],
      incomplete: true,
    });
  }
  return marked;
}

/**
 * The map while some row has no rate: every total, remainder and chart was added up without that
 * row, so none is given. What is left is the category list, each part with it marked `incomplete`.
 */
export function withheld(
  map: CashFlowMap,
  categories: Array<CashFlowCategory & { incomplete?: true }>,
) {
  const unknown = { income: null, expense: null, net: null };
  return {
    income: { total: null, sources: [] },
    expense: {
      total: null,
      categories: categories.map(category => ({
        ...category,
        previousAmount: null,
        children: category.children.map(child => ({ ...child, previousAmount: null })),
      })),
    },
    transfers: null,
    net: null,
    previous: map.previous ? unknown : null,
    sankey: { nodes: [], links: [] },
    treemap: [],
  };
}
