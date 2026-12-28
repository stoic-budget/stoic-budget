import { type GoalPaceVerdict, type GoalPlanResponse, monthsBetweenKeys } from '../../contracts';

export type { GoalPaceVerdict };
/** The plan's figures, before a verdict is given on them. */
export type GoalPlan = Omit<GoalPlanResponse, 'verdict'>;

/** Why a goal will not make its date, the mildest first. */
export const GOAL_PACE_PROBLEMS = ['behind', 'stalled', 'not_feasible', 'overdue'] as const;
export type GoalPaceProblem = (typeof GOAL_PACE_PROBLEMS)[number];

/** What a monthly amount is rounded by, in the currency the plan is in. */
export interface PaymentRounding {
  /** The whole sum the goal is for. */
  target: number;
  /** The smallest amount paid in the goal's own currency (a yen, a cent). */
  unit: number;
  /** Months the goal has been saved for, this one included. */
  months: number;
  /** What the pace is rounded to: a fils in a KWD plan, a cent otherwise (the default). */
  step?: number;
  /** The goal saves in another currency: the sum asked is rounded once more, in the plan's. */
  converted?: boolean;
}

/**
 * How many months of `perMonth` cover what is left; null when nothing is put
 * aside. Someone who pays the rounded amount the app asks for ends up to half a
 * unit short per payment: that is not one more month.
 */
export function monthsToSave(
  remaining: number,
  perMonth: number,
  { target, unit, months, step = 0.01, converted = false }: PaymentRounding,
): number | null {
  if (remaining === 0) return 0;
  if (perMonth <= 0) return null;
  // Payments made and to come: a goal mostly filled by one large sum has had few of them.
  const payments = Math.min(target / perMonth, months + remaining / perMonth);
  // The pace itself is rounded too: to a fils in a KWD plan, to a cent otherwise. A goal in
  // another currency also pays a sum rounded in the plan's before it is rounded in its own.
  const short = payments * (unit / 2 + (converted ? step : step / 2));
  return Math.max(Math.ceil((remaining - Math.min(short, perMonth / 2)) / perMonth), 1);
}

/** An arrival this many months late is "more than 100 years" away, not a date. */
const REMOTE_MONTHS = 1200;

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
  rounding: PaymentRounding;
}

/**
 * The honest reading of a goal's plan. Pace comes first: a goal on schedule is
 * fine even when it takes more than the budgets leave free, because the money
 * is in fact being put aside.
 */
export function goalPaceVerdict(
  plan: GoalPlan,
  evidence: GoalPaceEvidence,
  historyMonths: number,
): GoalPaceVerdict {
  const { perMonth, monthsObserved } = plan.pace;
  if (plan.status === 'unknown' || perMonth === null || plan.remaining === null) return 'unknown';
  if (plan.status === 'reached' || plan.status === 'no_deadline') return 'fine';
  if (plan.status === 'overdue') return 'overdue';
  if (evidence.fullMonths < 1 || !evidence.hasRecentData) return 'unknown';

  const grewThisMonth = evidence.movedThisMonth === null || evidence.movedThisMonth > 0;
  if (perMonth > 0) {
    // The month the goal was made in is rarely a whole one and drags the average down.
    const withoutPartialMonth = (perMonth * monthsObserved) / evidence.fullMonths;
    const needed = monthsToSave(plan.remaining, withoutPartialMonth, evidence.rounding) ?? 0;
    const left = plan.monthsLeft ?? 0;
    if (!plan.forecast.monthsLate || needed <= left) {
      // The plan counts this month as one still to come. With its money already in, a goal
      // that only just fits would be late again on the 1st: too close to call.
      return grewThisMonth && needed >= left ? 'unknown' : 'fine';
    }
  } else if (grewThisMonth) {
    return evidence.movedThisMonth === null ? 'unknown' : 'restarted';
  }

  // Without income in every month "free" is too low, and any goal would look impossible.
  if (plan.status === 'not_feasible' && evidence.incomeMonths >= historyMonths) {
    return 'not_feasible';
  }
  return perMonth > 0 ? 'behind' : 'stalled';
}

export function isPaceProblem(verdict: GoalPaceVerdict): verdict is GoalPaceProblem {
  return (GOAL_PACE_PROBLEMS as readonly string[]).includes(verdict);
}

export const paceSeverity = (problem: GoalPaceProblem): number =>
  GOAL_PACE_PROBLEMS.indexOf(problem);

export interface GoalPaceState {
  problem: GoalPaceProblem;
  /** The month the goal arrives at its pace, `YYYY-MM`; null when it never does. */
  forecastMonth: string | null;
}

/** What is kept of an arrival centuries away: later than any other, and never later again. */
const REMOTE_MONTH = '9999-12';

/** Whether the goal grows so slowly that naming the month it arrives in says nothing. */
export const isRemote = (plan: GoalPlan): boolean =>
  (plan.forecast.monthsLate ?? 0) > REMOTE_MONTHS;

export const paceState = (problem: GoalPaceProblem, plan: GoalPlan): GoalPaceState => ({
  problem,
  forecastMonth: isRemote(plan) ? REMOTE_MONTH : plan.forecast.month,
});

/**
 * Whether `next` is worth telling someone who was told `previous`: a graver
 * problem, or a later arrival. One month later is not: the forecast moves by
 * that much between a steady saver's contribution and the 1st of the next month.
 */
export function isWorse(previous: GoalPaceState | null, next: GoalPaceState): boolean {
  if (!previous) return true;
  const step = paceSeverity(next.problem) - paceSeverity(previous.problem);
  if (step !== 0) return step > 0;
  return (
    previous.forecastMonth !== null &&
    next.forecastMonth !== null &&
    monthsBetweenKeys(previous.forecastMonth, next.forecastMonth) > 1
  );
}
