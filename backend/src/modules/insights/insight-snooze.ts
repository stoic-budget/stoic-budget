import type { Insight } from '../../entities/insight.entity';
import type { InsightCandidate } from './analyzers/analyzer.interface';

/** How long a closed insight stays away when nothing about it grows. */
export const INSIGHT_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

const countIn = (data: Record<string, unknown> | null | undefined): number | null =>
  typeof data?.count === 'number' ? data.count : null;

/**
 * Closing an insight means "not now", not "never": it comes back a week after the
 * close, or sooner when the number it counts (unconfirmed rows, duplicates…) grows,
 * so a closed problem cannot be forgotten while it gets worse.
 */
export function isStillSnoozed(
  dismissed: Pick<Insight, 'dismissedAt' | 'data'>,
  candidate: Pick<InsightCandidate, 'data'>,
  now: Date,
): boolean {
  if (
    !dismissed.dismissedAt ||
    now.getTime() - dismissed.dismissedAt.getTime() >= INSIGHT_SNOOZE_MS
  ) {
    return false;
  }
  const before = countIn(dismissed.data);
  const after = countIn(candidate.data);
  return before === null || after === null || after <= before;
}
