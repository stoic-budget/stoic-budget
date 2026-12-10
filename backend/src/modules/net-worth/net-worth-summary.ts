import { roundToScale } from '../../common/utils/money.util';
import type { NetWorthAssetLine, NetWorthClassificationItem, NetWorthPoint } from '../../contracts';

/**
 * Totals per classification bucket, with unlabelled lines kept as their own
 * `null` bucket rather than dropped — how much is still unclassified is worth
 * seeing, not hiding.
 */
export function groupBy(
  lines: NetWorthAssetLine[],
  pick: (line: NetWorthAssetLine) => string | null,
  total: number,
): NetWorthClassificationItem[] {
  const totals = new Map<string | null, number>();
  for (const line of lines) {
    const key = pick(line);
    totals.set(key, (totals.get(key) ?? 0) + (line.amount ?? 0));
  }

  return [...totals.entries()]
    .map(([key, amount]) => ({
      key,
      amount: roundToScale(amount),
      percent: total > 0 ? roundToScale((amount / total) * 100) : 0,
    }))
    .filter(item => item.amount !== 0)
    .sort((a, b) => b.amount - a.amount);
}

/**
 * The peak of a series, or null when it never rose above zero, or when a day of
 * it is unknown: that day could have been the high.
 */
export function highestPoint(points: NetWorthPoint[]): { value: number; date: string } | null {
  let best: { value: number; date: string } | null = null;
  for (const { value, date } of points) {
    if (value === null) return null;
    if (!best || value > best.value) best = { value, date };
  }
  return best && best.value > 0 ? best : null;
}
