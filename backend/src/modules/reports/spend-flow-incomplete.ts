import { convertRows, type DayConvert, wasLeftOut } from '../exchange-rates/day-converter';
import type { SpendFlow } from './spend-flow.types';

/**
 * Marks the category and merchant nodes whose spending includes a row the converter had no rate
 * for: that row is 0 in the flow, so the node shows a part, not the figure (`incomplete`).
 */
export function markIncompleteNodes(
  flow: SpendFlow,
  rows: ReadonlyArray<{
    categoryId: string | null;
    merchantKey: string | null;
    total: string;
    currency: string | null;
    day: string;
  }>,
  convert: DayConvert,
  currency: string,
  categories: ReadonlyArray<{ id: string; parentId: string | null }>,
): SpendFlow {
  const leftOut = rows.filter(row =>
    wasLeftOut(
      convert,
      { amount: row.total, currency: row.currency },
      convertRows(convert, { ...row, amount: row.total }, currency),
    ),
  );
  if (leftOut.length === 0) return flow;
  const parents = new Map(categories.map(category => [category.id, category.parentId]));
  const rootOf = (id: string | null): string => {
    let current = id;
    for (let guard = 0; current && parents.get(current) && guard < 10; guard += 1) {
      current = parents.get(current) ?? current;
    }
    return current ?? '__none__';
  };
  const ids = new Set<string>();
  for (const row of leftOut) {
    const root = rootOf(row.categoryId);
    ids.add(`cat:${root}`);
    ids.add(`m:${root}:${row.merchantKey?.trim() || '__none__'}`);
  }
  return {
    ...flow,
    nodes: flow.nodes.map(node => (ids.has(node.id) ? { ...node, incomplete: true } : node)),
  };
}
