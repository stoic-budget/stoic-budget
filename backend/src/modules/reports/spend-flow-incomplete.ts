import { convertRows, type DayConvert, wasLeftOut } from '../exchange-rates/day-converter';
import type { RatedSpendFlow, SpendFlow } from './spend-flow.types';

/**
 * Marks the category and merchant nodes whose spending includes a row the converter had no rate
 * for (`incomplete`) and takes their figures away: that row is 0 in the flow, so what is left is a
 * part. A row of something the flow does not show marks the "other" node it would have fallen into.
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
): RatedSpendFlow {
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
  const shown = new Set(flow.nodes.map(node => node.id));
  const ids = new Set<string>();
  for (const row of leftOut) {
    const root = rootOf(row.categoryId);
    const merchant = row.merchantKey?.trim() || '__none__';
    const children = [`m:${root}:${merchant}`, `sub:${root}:${subOf(row.categoryId)}`];
    const held = [`cat:${root}`, `m:${merchant}`, ...children].filter(id => shown.has(id));
    for (const id of held) ids.add(id);
    if (held.length === 0) {
      ids.add('cat:__other__').add('other:merchants');
    } else if (held.includes(`cat:${root}`) && !children.some(id => shown.has(id))) {
      ids.add(`other:${root}`);
    }
  }
  return mark(flow, ids);
}

/** The tag flow's nodes (`tag:<id>`) holding a row with no rate. */
export function markIncompleteTags(
  flow: SpendFlow,
  rows: ReadonlyArray<{ tagId: string; total: string; currency: string | null; day: string }>,
  convert: DayConvert,
  currency: string,
): RatedSpendFlow {
  const shown = new Set(flow.nodes.map(node => node.id));
  const ids = new Set(
    rows
      .filter(row =>
        wasLeftOut(
          convert,
          { amount: row.total, currency: row.currency },
          convertRows(convert, { ...row, amount: row.total }, currency),
        ),
      )
      .map(row => (shown.has(`tag:${row.tagId}`) ? `tag:${row.tagId}` : 'other:tags')),
  );
  return ids.size === 0 ? flow : mark(flow, ids);
}

/** The total is a part too, so no node has a share of it, and no link leads a figure into a gap. */
function mark(flow: SpendFlow, ids: ReadonlySet<string>): RatedSpendFlow {
  const unknown = { amount: null, share: null, incomplete: true };
  return {
    total: flow.total,
    nodes: flow.nodes.map(node =>
      node.id === 'total' || ids.has(node.id)
        ? { ...node, ...unknown }
        : { ...node, share: null },
    ),
    links: flow.links.map(link => (ids.has(link.target) ? { ...link, value: null } : link)),
  };
}
