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
  // The first-level subcategory on the way to the root, as the flow names it.
  const subOf = (id: string | null): string => {
    let current = id;
    for (let guard = 0; current && guard < 10; guard += 1) {
      const parent = parents.get(current);
      if (!parent) return '__none__';
      if (!parents.get(parent)) return current;
      current = parent;
    }
    return '__none__';
  };
  const ids = new Set<string>();
  for (const row of leftOut) {
    const root = rootOf(row.categoryId);
    const merchant = row.merchantKey?.trim() || '__none__';
    ids.add(`cat:${root}`);
    ids.add(`m:${root}:${merchant}`);
    ids.add(`sub:${root}:${subOf(row.categoryId)}`);
    ids.add(`m:${merchant}`);
  }
  return mark(flow, ids);
}

/** The tag flow's nodes (`tag:<id>`) holding a row with no rate. */
export function markIncompleteTags(
  flow: SpendFlow,
  rows: ReadonlyArray<{ tagId: string; total: string; currency: string | null; day: string }>,
  convert: DayConvert,
  currency: string,
): SpendFlow {
  const ids = new Set(
    rows
      .filter(row =>
        wasLeftOut(
          convert,
          { amount: row.total, currency: row.currency },
          convertRows(convert, { ...row, amount: row.total }, currency),
        ),
      )
      .map(row => `tag:${row.tagId}`),
  );
  return ids.size === 0 ? flow : mark(flow, ids);
}

function mark(flow: SpendFlow, ids: ReadonlySet<string>): SpendFlow {
  return {
    ...flow,
    nodes: flow.nodes.map(node => (ids.has(node.id) ? { ...node, incomplete: true } : node)),
  };
}
