import { roundToScale } from '../../common/utils/money.util';
import type { MissingRate } from '../../contracts/money/rated';
import type { Budget } from '../../entities/budget.entity';
import type { Subscription } from '../../entities/subscription.entity';
import { gapOf } from '../exchange-rates/missing-days';
import { countChargesBetween } from '../subscriptions/charge-calendar.util';
import { localDay } from './budget-period.util';
import type { SubscriptionReserve } from './budget-types';

export interface LinkedSubscriptions {
  subscriptions: Subscription[];
  paidAhead: Map<string, Set<string>>;
}

/**
 * What the budget's subscriptions will still take: each charge from today (or the period's start,
 * if later) to the period's end. Paid ones are behind today and their rows are in spentAmount
 * already; a payment made early has moved the next charge past it. A charge with no rate to the
 * budget's currency makes the reserve unknown; its currency is answered in `missing`.
 */
export async function reserveSubscriptions(
  budget: Budget,
  period: { start: Date; end: Date },
  today: Date,
  linked: LinkedSubscriptions,
  rateOf: (from: string) => Promise<number | null>,
  /** The budget's currency when it is not the workspace's: a gap then names it. */
  to?: string,
): Promise<{ reserve: SubscriptionReserve; missing: MissingRate[] }> {
  const reserve: SubscriptionReserve = { amount: 0, items: [] };
  const missing: MissingRate[] = [];
  const from = period.start > today ? period.start : today;
  if (from > period.end) return { reserve, missing };

  let total = 0;
  const own = linked.subscriptions.filter(subscription => subscription.budgetId === budget.id);
  for (const subscription of own) {
    const count = countChargesBetween(
      subscription.nextChargeDate,
      subscription,
      from,
      period.end,
      linked.paidAhead.get(subscription.id),
    );
    if (count === 0) continue;
    const rate = await rateOf(subscription.currency);
    if (rate === null) {
      missing.push(gapOf(subscription.currency.toUpperCase(), localDay(today), to));
    }
    const amount = rate === null ? null : Number(subscription.amount) * count * rate;
    total += amount ?? 0;
    reserve.items.push({
      subscriptionId: subscription.id,
      vendorName: subscription.vendorName,
      amount: amount === null ? null : roundToScale(amount, budget.currency),
    });
  }
  reserve.amount = missing.length > 0 ? null : roundToScale(total, budget.currency);
  return { reserve, missing };
}
