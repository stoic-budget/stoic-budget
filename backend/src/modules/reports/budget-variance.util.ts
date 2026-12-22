import type { PayPeriodContext } from '../../contracts';
import { plannedParts } from '../budgets/budget-plan.util';
import { daysIn } from '../budgets/left-to-spend.util';

/** The overlap of two inclusive date windows, or null when they do not meet. */
export function overlap(
  a: { from: string; to: string },
  b: { from: string | null; to: string | null },
): { from: string; to: string } | null {
  const from = b.from && b.from > a.from ? b.from : a.from;
  const to = b.to && b.to < a.to ? b.to : a.to;
  return to < from ? null : { from, to };
}

/**
 * What a budget plans over a window: each of its periods gives the days of it
 * in the window their share of its limit, spread over the days of the period
 * the budget governs (`plannedParts`, as the dashboard's tile plans). A budget
 * that starts on the 20th plans its whole limit for that month; a period's
 * covers and an earlier limit are in the limit it had.
 */
export function plannedForWindow(
  budget: Parameters<typeof plannedParts>[0],
  window: { from: string; to: string },
  payPeriod?: PayPeriodContext | null,
): number {
  return plannedParts(budget, window, payPeriod).reduce(
    (sum, { part, limit, governedDays }) => sum + (limit * daysIn(part)) / governedDays,
    0,
  );
}

/** A category and every category under it, however deep. */
export function categoryFamily(
  categoryId: string,
  parentOf: ReadonlyMap<string, string | null>,
): Set<string> {
  const family = new Set([categoryId]);
  // A category belongs when any of its ancestors does. Walking up from each one
  // is cheap at the size of a category tree, and a cycle stops at a seen id.
  for (const id of parentOf.keys()) {
    const seen = new Set<string>();
    let cursor: string | null | undefined = id;
    while (cursor && !seen.has(cursor)) {
      if (cursor === categoryId) {
        family.add(id);
        break;
      }
      seen.add(cursor);
      cursor = parentOf.get(cursor);
    }
  }
  return family;
}
