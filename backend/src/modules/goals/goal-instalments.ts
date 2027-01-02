import { roundToScale } from '../../common/utils/money.util';
import { type PayPeriodContext, shiftMonth } from '../../contracts';
import { amountScaleOf } from '../../contracts/common/currency-minor-units';
import { dayKey, monthsUntil, periodDaysOfKey, periodKeyAt } from '../pay-period/pay-period-dates';
import { smallestPayment } from './goal-money.util';
import type { GoalsService } from './goals.service';

/** What a goal still needs, and how much of what it holds came in the running month. */
export interface GoalMoney {
  remaining: number;
  paid: number;
}

/** The same in the workspace's currency, with the least that can be paid into the goal. */
export const goalMoneyAt = (
  goal: { remaining: number | null; currency: string },
  paid: number | undefined,
  rate: number,
): GoalMoney & { unit: number } => ({
  remaining: Number(goal.remaining) * rate,
  paid: (paid ?? 0) * rate,
  unit: smallestPayment(goal.currency) * rate,
});

/** Whole cents, so a sum paid as named compares equal to it. */
const cents = (amount: number): number => Math.round(amount * 100);

/**
 * What a goal needs a month to be reached on its date: what the running month
 * began with, over the workspace's months to go, that one counted. So paying
 * this month's sum does not change it. More than that sum lowers it for the
 * months after. In the last month it is what is left. The goal's page and the
 * forecast both ask here.
 */
export function goalMonthly(
  { remaining, paid }: GoalMoney,
  targetDate: string,
  now: Date,
  payPeriod?: PayPeriodContext | null,
  /** The currency of the sums: the share is counted in its stored units (fils for KWD). */
  currency?: string | null,
): { monthsLeft: number; perMonth: number } {
  const monthsLeft = monthsUntil(now, targetDate, payPeriod);
  if (monthsLeft <= 1 || remaining <= 0) return { monthsLeft, perMonth: remaining };
  const scale = 10 ** amountScaleOf(currency);
  const units = (amount: number): number => Math.round(amount * scale);
  const share = Math.round((units(remaining) + units(paid)) / monthsLeft);
  if (units(paid) <= share) return { monthsLeft, perMonth: share / scale };
  return { monthsLeft, perMonth: remaining / (monthsLeft - 1) };
}

/**
 * That sum as dated payments up to `until`, adding up to what remains. The
 * running month's is due today, less what is already in: its first day is
 * behind us, and today keeps it out of the next month's money. Every later one
 * is due on its month's first day. The last takes the cents that rounding left.
 * A gap no payment in the goal's currency can close is not asked for this month.
 */
export function goalInstalments(
  money: GoalMoney & { unit: number },
  targetDate: string,
  now: Date,
  until: string,
  payPeriod?: PayPeriodContext | null,
): Array<{ date: string; amount: number }> {
  const { monthsLeft, perMonth } = goalMonthly(money, targetDate, now, payPeriod);
  const monthly = roundToScale(perMonth);
  // Less than half the least payment of the goal's currency is what conversion left, not owed.
  const owed = cents(monthly) - cents(money.paid);
  const dueNow = owed * 2 <= cents(money.unit) ? 0 : owed / 100;
  const thisMonth = periodKeyAt(payPeriod, now);
  const instalments: Array<{ date: string; amount: number }> = [];
  let left = roundToScale(money.remaining);
  for (let index = 0; index < monthsLeft; index += 1) {
    const date =
      index === 0 ? dayKey(now) : periodDaysOfKey(payPeriod, shiftMonth(thisMonth, index)).from;
    if (date > until) break;
    const due = Math.min(index === 0 ? dueNow : monthly, left);
    const amount = index === monthsLeft - 1 ? left : due;
    left = roundToScale(left - amount);
    if (amount > 0) instalments.push({ date, amount });
  }
  return instalments;
}

/**
 * What a month's movement counts as paid in. Money taken out counts as nothing
 * paid, so it is spread over all the months rather than asked back at once; a
 * followed account that climbed out of an overdraft, only as what it holds.
 */
export function paidOf(moved: number | null | undefined, saved: number | null | undefined): number {
  return Math.min(Math.max(moved ?? 0, 0), saved ?? 0);
}

/** `paidOf` for the running month of each goal that moved in it, by goal id. */
export async function paidThisMonth(
  goals: Pick<GoalsService, 'findAll'>,
  workspaceId: string,
  now: Date,
  payPeriod?: PayPeriodContext | null,
): Promise<Map<string, number>> {
  const moved = await goals.findAll(workspaceId, periodKeyAt(payPeriod, now));
  return new Map(moved.map(goal => [goal.id, paidOf(goal.contributedInMonth, goal.currentAmount)]));
}
