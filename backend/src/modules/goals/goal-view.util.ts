import { roundToScale } from '../../common/utils/money.util';
import { dayInZone } from '../../common/utils/workspace-time-zone.util';
import type { GoalAccount } from '../../contracts';
import type { Goal, GoalContribution } from '../../entities';
import { toNumber } from './goal-money.util';
import type { GoalProgress } from './goal-progress.service';
import type { LinkedTransaction } from './goal-transaction-link.service';

export interface GoalWithProgress {
  id: string;
  name: string;
  targetAmount: number;
  currency: string;
  targetDate: string | null;
  currentAmount: number | null;
  remaining: number | null;
  percent: number | null;
  isReached: boolean;
  createdAt: Date;
  cover: GoalCover | null;
  account: GoalAccount | null;
  /** When someone marked the goal done; null while it is open. */
  completedAt: Date | null;
  /** Only set when the list was asked for one month: what was put aside in it, null while unknown. */
  contributedInMonth?: number | null;
}

/**
 * How the client should draw the goal's picture. `preset` is a bundled tile it
 * draws itself; `photo` carries the URL of the stored file, served as a static
 * upload. The credit line travels with it because a CC image may not be shown
 * without one.
 */
export type GoalCover =
  | { kind: 'preset'; preset: string }
  | { kind: 'photo'; url: string; attribution: string | null; sourceUrl: string | null };

export interface GoalDetail extends GoalWithProgress {
  contributions: Array<{
    id: string;
    amount: number;
    contributionDate: string;
    note: string | null;
    createdAt: Date;
    transaction: LinkedTransaction | null;
  }>;
}

const NO_PROGRESS: GoalProgress = { amount: 0, account: null, since: null };

export function toProgress(goal: Goal, progress: GoalProgress = NO_PROGRESS): GoalWithProgress {
  const targetAmount = toNumber(goal.targetAmount);
  const current = roundToScale(progress.amount, goal.currency);
  // A followed account with no rate to the goal's currency: progress is unknown, not 0.
  const unknown = progress.account?.status === 'no_rate';

  return {
    id: goal.id,
    name: goal.name,
    targetAmount,
    currency: goal.currency,
    targetDate: goal.targetDate,
    currentAmount: unknown ? null : current,
    // A goal can be overshot; what is left to save is never negative.
    remaining: unknown ? null : roundToScale(Math.max(targetAmount - current, 0), goal.currency),
    percent: unknown ? null : targetAmount > 0 ? roundToScale((current / targetAmount) * 100) : 0,
    isReached: !unknown && current >= targetAmount,
    createdAt: goal.createdAt,
    cover: toCover(goal),
    account: progress.account,
    completedAt: goal.completedAt ?? null,
  };
}

function toCover(goal: Goal): GoalCover | null {
  if (goal.coverPreset) {
    return { kind: 'preset', preset: goal.coverPreset };
  }
  if (goal.coverFile) {
    // Served statically, like user avatars: the name is a fresh uuid and only
    // ever reaches a client that was allowed to read this goal.
    return {
      kind: 'photo',
      url: `/uploads/goal-covers/${goal.coverFile}`,
      attribution: goal.coverAttribution,
      sourceUrl: goal.coverSourceUrl,
    };
  }
  return null;
}

export function goalSnapshot(goal: Goal) {
  return {
    name: goal.name,
    targetAmount: toNumber(goal.targetAmount),
    currency: goal.currency,
    targetDate: goal.targetDate ?? null,
    walletId: goal.walletId ?? null,
    completedAt: goal.completedAt ?? null,
  };
}

export function contributionSnapshot(contribution: GoalContribution) {
  return {
    id: contribution.id,
    amount: toNumber(contribution.amount),
    contributionDate: contribution.contributionDate,
    note: contribution.note ?? null,
  };
}

/**
 * Where a goal's done mark falls against a month (`until` is the day after its last day), read
 * on the workspace's calendar: a month's card leaves out a goal marked done before it, shows one
 * marked done in it as done, and shows one marked done later as still open, as it was then.
 */
export function doneMarkInMonth(
  completedAt: Date | null,
  period: { from: string; until: string },
  zone: string,
): 'before' | 'during' | 'later' {
  const day = completedAt ? dayInZone(completedAt, zone) : null;
  if (day === null || day >= period.until) return 'later';
  return day < period.from ? 'before' : 'during';
}

/** A goal on a month's card: done only if marked done in that month, with what it got in it. */
export function asInMonth(
  view: GoalWithProgress,
  mark: 'before' | 'during' | 'later' | null,
  contributedInMonth: number | null | undefined,
): GoalWithProgress {
  return { ...view, completedAt: mark === 'during' ? view.completedAt : null, contributedInMonth };
}
