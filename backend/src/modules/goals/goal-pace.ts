import type { GoalPlanResponse } from '../../contracts';

/** Why a goal will not make its date, the mildest first. */
export const GOAL_PACE_PROBLEMS = ['behind', 'stalled', 'not_feasible', 'overdue'] as const;
export type GoalPaceProblem = (typeof GOAL_PACE_PROBLEMS)[number];

/**
 * `fine`: it makes its date, has none, or is reached. `unknown`: the data does
 * not support a verdict, which is not the same as good news.
 */
export type GoalPaceVerdict = GoalPaceProblem | 'fine' | 'unknown';

/** What the plan's averages rest on. The plan shows figures; telling someone they will fail needs these too. */
export interface GoalPaceEvidence {
  /** Months of the history window with any income in them. */
  incomeMonths: number;
  /** Months of the history window the goal existed in from their first day. */
  fullMonths: number;
  /** What the goal moved by in the month not over yet; null when it cannot be told. */
  movedThisMonth: number | null;
  /** Whether the last complete month has any counted row, or the goal moved in it. */
  hasRecentData: boolean;
}

/**
 * The honest reading of a goal's plan. Pace comes first: a goal on schedule is
 * fine even when it takes more than the budgets leave free, because the money
 * is in fact being put aside.
 */
export function goalPaceVerdict(
  plan: GoalPlanResponse,
  evidence: GoalPaceEvidence,
  historyMonths: number,
): GoalPaceVerdict {
  const { perMonth, monthsObserved } = plan.pace;
  if (plan.status === 'unknown' || perMonth === null || plan.remaining === null) return 'unknown';
  if (plan.status === 'reached' || plan.status === 'no_deadline') return 'fine';
  if (plan.status === 'overdue') return 'overdue';
  if (evidence.fullMonths < 1 || !evidence.hasRecentData) return 'unknown';

  if (perMonth > 0) {
    if (!plan.forecast.monthsLate) return 'fine';
    // The month the goal was made in is rarely a whole one and drags the average down.
    const withoutPartialMonth = (perMonth * monthsObserved) / evidence.fullMonths;
    if (Math.ceil(plan.remaining / withoutPartialMonth) <= (plan.monthsLeft ?? 0)) return 'fine';
  } else if (evidence.movedThisMonth === null || evidence.movedThisMonth > 0) {
    // Money came in after the months the pace reads: it has just started to grow.
    return 'unknown';
  }

  // Without income in every month "free" is too low, and any goal would look impossible.
  if (plan.status === 'not_feasible' && evidence.incomeMonths >= historyMonths) {
    return 'not_feasible';
  }
  return perMonth > 0 ? 'behind' : 'stalled';
}

export function isPaceProblem(verdict: GoalPaceVerdict): verdict is GoalPaceProblem {
  return verdict !== 'fine' && verdict !== 'unknown';
}

export const paceSeverity = (problem: GoalPaceProblem): number =>
  GOAL_PACE_PROBLEMS.indexOf(problem);

export interface GoalPaceState {
  problem: GoalPaceProblem;
  /** The month the goal arrives at its pace, `YYYY-MM`; null when it never does. */
  forecastMonth: string | null;
}

/** Whether `next` is worth telling someone who was told `previous`: a graver problem, or a later arrival. */
export function isWorse(previous: GoalPaceState | null, next: GoalPaceState): boolean {
  if (!previous) return true;
  const step = paceSeverity(next.problem) - paceSeverity(previous.problem);
  if (step !== 0) return step > 0;
  return (
    previous.forecastMonth !== null &&
    next.forecastMonth !== null &&
    next.forecastMonth > previous.forecastMonth
  );
}
