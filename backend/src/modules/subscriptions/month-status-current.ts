import type { Repository } from 'typeorm';
import { roundToScale } from '../../common/utils/money.util';
import type { SubscriptionMonthStatus } from '../../contracts';
import type { Subscription } from '../../entities/subscription.entity';
import type { SubscriptionCharge } from '../../entities/subscription-charge.entity';
import type { DateRange } from '../pay-period/pay-period-dates';
import * as calendar from './charge-calendar.util';
import { CurrencyTotals } from './currency-totals';
import type { WorkspaceMoney } from './month-status-history';
import { recordedPayments } from './recorded-payments';
import { toDay } from './subscription-charge-row';

type Item = SubscriptionMonthStatus['items'][number];

/**
 * The month under way (or one still ahead): what its recorded payments came
 * to, as a month that is over is told (#1788), and the active subscriptions'
 * charges still to come at their price. `today` splits the two.
 */
export async function currentMonthStatus(
  charges: Repository<SubscriptionCharge>,
  money: WorkspaceMoney,
  workspaceId: string,
  active: Subscription[],
  { key, period, today }: { key: string; period: DateRange; today: Date },
): Promise<SubscriptionMonthStatus> {
  const recorded = await recordedPayments(charges, money, workspaceId, period);
  const status = {
    paidAmount: recorded.paidAmount,
    paidCount: [...recorded.counts.values()].reduce((sum, count) => sum + count, 0),
    unpaidAmount: 0,
    unpaidCount: 0,
  };
  const paidByCurrency = recorded.paidByCurrency;
  const unpaidByCurrency = new CurrencyTotals();
  // The month under way also says what each row's amount is made of (see `charges`).
  const items = new Map(
    [...recorded.items].map(([id, item]) => {
      const own = recorded.own.get(id);
      const charges = own && {
        price: own.price,
        settled: own.settled.size,
        withoutPayment: 0,
        toCome: 0,
      };
      return [id, charges ? { ...item, charges } : item];
    }),
  );

  for (const sub of active) {
    const byDate = calendar.splitMonthCharges(
      sub.nextChargeDate ? new Date(sub.nextChargeDate) : null,
      sub,
      today,
      period,
    );
    const total = byDate.paid + byDate.unpaid;
    if (total === 0) continue;
    const payments = recorded.counts.get(sub.id) ?? 0;
    // A payment recorded this month is paid whatever the date says.
    const unpaid = total - Math.min(total, Math.max(byDate.paid, payments));
    // A charge date gone by with no payment still counts as paid at the price (#1693, not this fix).
    const assumed = Math.max(0, byDate.paid - payments);
    if (unpaid + assumed === 0) continue;

    const price = Number(sub.amount);
    paidByCurrency.add(sub.currency, price * assumed);
    unpaidByCurrency.add(sub.currency, price * unpaid);
    // At today's rate; a currency with none is named (#787) and what adds it is null.
    const amount =
      money.currency && sub.currency.toUpperCase() !== money.currency
        ? await money.convert(price, sub.currency, today)
        : price;
    status.paidAmount += amount * assumed;
    status.paidCount += assumed;
    status.unpaidAmount += amount * unpaid;
    status.unpaidCount += unpaid;

    const paidPart = items.get(sub.id);
    items.set(sub.id, {
      ...paidPart,
      subscriptionId: sub.id,
      vendorName: sub.vendorName,
      vendorDomain: sub.vendorDomain ?? null,
      amount:
        money.isMissing(sub.currency) || paidPart?.amount === null
          ? null
          : roundToScale((paidPart?.amount ?? 0) + amount * (unpaid + assumed)),
      paid: unpaid === 0,
      nextChargeDate: toDay(sub.nextChargeDate),
      charges: {
        price: { amount: roundToScale(price), currency: sub.currency.toUpperCase() },
        settled: recorded.own.get(sub.id)?.settled.size ?? 0,
        withoutPayment: assumed,
        toCome: unpaid,
      },
    });
  }

  return {
    currency: money.currency,
    month: key,
    ...status,
    paidAmount: money.known(roundToScale(status.paidAmount)),
    unpaidAmount: money.known(roundToScale(status.unpaidAmount)),
    paidByCurrency: paidByCurrency.list(),
    unpaidByCurrency: unpaidByCurrency.list(),
    items: [...items.values()].sort(
      (a: Item, b: Item) =>
        Number(a.paid) - Number(b.paid) ||
        (a.nextChargeDate ?? '').localeCompare(b.nextChargeDate ?? ''),
    ),
    ...money.missing(),
  };
}
