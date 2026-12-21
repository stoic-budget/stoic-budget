import { roundToScale } from '../../common/utils/money.util';
import { type PayPeriodContext, shiftMonth } from '../../contracts';
import { dayKey, monthsUntil, periodDaysOfKey, periodKeyAt } from '../pay-period/pay-period-dates';

/**
 * What a goal needs a month to be reached on its date: what is left over the
 * workspace's months to go, the running one counted. The goal's page and the
 * forecast both ask here, so they name one sum.
 */
export function goalMonthly(
  remaining: number,
  targetDate: string,
  now: Date,
  payPeriod?: PayPeriodContext | null,
): { monthsLeft: number; perMonth: number } {
  const monthsLeft = monthsUntil(now, targetDate, payPeriod);
  return { monthsLeft, perMonth: remaining / Math.max(monthsLeft, 1) };
}

/**
 * That sum as dated payments up to `until`, adding up to `remaining`. The
 * running month's is due today: its first day is behind us, and today keeps it
 * out of the next month's money. Every later one is due on its month's first
 * day. The last takes the cents that rounding left.
 */
export function goalInstalments(
  remaining: number,
  targetDate: string,
  now: Date,
  until: string,
  payPeriod?: PayPeriodContext | null,
): Array<{ date: string; amount: number }> {
  const { monthsLeft, perMonth } = goalMonthly(remaining, targetDate, now, payPeriod);
  const monthly = roundToScale(perMonth);
  const thisMonth = periodKeyAt(payPeriod, now);
  const instalments: Array<{ date: string; amount: number }> = [];
  let left = roundToScale(remaining);
  for (let index = 0; index < monthsLeft; index += 1) {
    const date =
      index === 0 ? dayKey(now) : periodDaysOfKey(payPeriod, shiftMonth(thisMonth, index)).from;
    if (date > until) break;
    const amount = index === monthsLeft - 1 ? left : Math.min(monthly, left);
    left = roundToScale(left - amount);
    if (amount > 0) instalments.push({ date, amount });
  }
  return instalments;
}
