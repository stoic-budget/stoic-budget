import { Between, type FindOperator, type Repository } from 'typeorm';
import { roundToScale } from '../../common/utils/money.util';
import { rateGaps } from '../../common/utils/rate-gaps';
import type { PayPeriodContext, SubscriptionMonthStatus } from '../../contracts';
import type { MissingRate } from '../../contracts/money/rated';
import type { SubscriptionCharge } from '../../entities/subscription-charge.entity';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { rateOrNull } from '../exchange-rates/rate-lookup';
import {
  type DateRange,
  dayKey,
  periodKeyAt,
  periodRangeAt,
  periodRangeOfKey,
} from '../pay-period/pay-period-dates';
import { CurrencyTotals } from './currency-totals';
import { toDay } from './subscription-charge-row';

/**
 * A month here is the workspace's own (`settings.monthStart`): the calendar
 * month unless it starts on another day.
 */

/** Turns an amount into the workspace currency at the rate of a given day. */
export type ConvertAt = (amount: number, currency: string, day: Date) => Promise<number>;

/** The workspace currency (upper case, null when unset) and a converter into it. */
export interface WorkspaceMoney {
  currency: string | null;
  convert: ConvertAt;
  /** The currencies `convert` found no rate for, to name on the page (#787); nothing when none. */
  missing: () => { missingRates?: string[]; missing?: MissingRate[] };
  /** This currency had no rate for a day `convert` was asked about. */
  isMissing: (currency: string) => boolean;
  /** A figure that added a currency without a rate is null, never a left-out or face-value sum. */
  known: <T>(value: T) => T | null;
}

export function workspaceMoney(
  rates: Pick<ExchangeRatesService, 'getRateOrNull'>,
  workspaceId: string,
  workspaceCurrency: string | null | undefined,
): WorkspaceMoney {
  const currency = workspaceCurrency?.toUpperCase() ?? null;
  const gaps = rateGaps();
  // Each charge at its own day's rate; a currency with no rate that day is named, and what adds it is null.
  const convert: ConvertAt = async (amount, from, day) => {
    if (!currency) {
      return amount;
    }
    const rate = await rateOrNull(rates, from, currency, workspaceId, day);
    if (rate !== null) return amount * rate;
    gaps.note(from, day);
    return 0;
  };
  return { currency, convert, missing: gaps.report, isMissing: gaps.isMissing, known: gaps.known };
}

const localDay = dayKey;

/** The days of a month as a `date` column filter, first to last. */
const monthDays = ({ start, end }: DateRange): FindOperator<Date> =>
  Between(localDay(start), localDay(end)) as unknown as FindOperator<Date>;

/** `month` (`YYYY-MM`) is over: it is before the month `today` is in. */
export function isPastMonth(
  month: string | undefined,
  today: Date,
  payPeriod?: PayPeriodContext | null,
): month is string {
  return month !== undefined && month < periodKeyAt(payPeriod, today);
}

/**
 * The month a status is for (`month`, or the one `today` is in) with its name,
 * its range, and the day that splits paid from still to pay: today, or the
 * month's first day when it is still ahead.
 */
export function monthInView(
  month: string | undefined,
  today: Date,
  payPeriod?: PayPeriodContext | null,
): { key: string; period: DateRange; today: Date } {
  const current = periodKeyAt(payPeriod, today);
  if (!month || month <= current) {
    return { key: current, period: periodRangeAt(payPeriod, today), today };
  }
  const period = periodRangeOfKey(payPeriod, month);
  return { key: month, period, today: period.start };
}

type Item = SubscriptionMonthStatus['items'][number];

/** A month's recorded payments, per subscription and together. */
export interface RecordedPayments {
  /** One row per subscription that has a payment in the month. */
  items: Map<string, Item>;
  /** How many payments each subscription has in the month. */
  counts: Map<string, number>;
  /** In the workspace currency, each payment at its own day's rate. */
  paidAmount: number;
  paidByCurrency: CurrencyTotals;
}

/**
 * The payments recorded in a month (the subscription's charges, each linked to
 * the bank row Spent and Reports count, or typed in by hand), at the amount and
 * in the currency each went out in, converted at its own day's rate. A row says
 * what the subscription's price planned for the charges they settled when the
 * payments differ from it: a new price, a part payment, another currency, a
 * second payment of one charge.
 */
export async function recordedPayments(
  charges: Repository<SubscriptionCharge>,
  { currency, convert, isMissing }: WorkspaceMoney,
  workspaceId: string,
  month: DateRange,
): Promise<RecordedPayments> {
  const rows = await charges.find({
    where: { workspaceId, chargeDate: monthDays(month) },
    relations: { subscription: true },
    order: { chargeDate: 'ASC' },
  });

  const recorded: RecordedPayments = {
    items: new Map(),
    counts: new Map(),
    paidAmount: 0,
    paidByCurrency: new CurrencyTotals(),
  };
  const own = new Map<
    string,
    { payments: CurrencyTotals; planned: number; settled: Set<string> }
  >();
  for (const charge of rows) {
    // A `date` column comes back as `YYYY-MM-DD`; read as a local day, not UTC midnight.
    const dayText =
      charge.chargeDate instanceof Date
        ? localDay(charge.chargeDate)
        : String(charge.chargeDate).slice(0, 10);
    const day = new Date(`${dayText}T00:00:00`);
    const amount = Number(charge.amount);
    recorded.paidByCurrency.add(charge.currency, amount);
    const converted =
      currency && charge.currency.toUpperCase() !== currency
        ? await convert(amount, charge.currency, day)
        : amount;
    recorded.paidAmount += converted;
    const id = charge.subscriptionId;
    recorded.counts.set(id, (recorded.counts.get(id) ?? 0) + 1);
    const paid = own.get(id) ?? { payments: new CurrencyTotals(), planned: 0, settled: new Set() };
    paid.payments.add(charge.currency, amount);
    // Two payments of one charge were planned once: the second shows as more than planned.
    const settles = toDay(charge.expectedDate) ?? `charge:${charge.id}`;
    if (!paid.settled.has(settles)) paid.planned += Number(charge.expectedAmount);
    paid.settled.add(settles);
    own.set(id, paid);
    const item = recorded.items.get(id);
    recorded.items.set(id, {
      subscriptionId: id,
      vendorName: charge.subscription.vendorName,
      vendorDomain: charge.subscription.vendorDomain ?? null,
      amount:
        isMissing(charge.currency) || item?.amount === null
          ? null
          : roundToScale((item?.amount ?? 0) + converted),
      paid: true,
      nextChargeDate: dayText,
      ...paidAgainstPlan(paid.payments, paid.planned, charge.subscription.currency),
    });
  }
  return recorded;
}

/** The payments in their own currencies, and the price they were expected at when it differs. */
function paidAgainstPlan(
  totals: CurrencyTotals,
  expected: number,
  subscriptionCurrency: string,
): Pick<Item, 'payments' | 'planned'> {
  const payments = totals.list();
  const planned = { amount: roundToScale(expected), currency: subscriptionCurrency.toUpperCase() };
  const asPlanned =
    payments.length === 1 &&
    payments[0].currency === planned.currency &&
    payments[0].amount === planned.amount;
  return asPlanned ? { payments } : { payments, planned };
}

/**
 * A month that is over, told by what was charged in it: the subscriptions that
 * charged then, cancelled ones included, at the amounts that went out. One that
 * did not exist yet, or charged nothing, is not in it; nothing is left to come.
 */
export async function pastMonthStatus(
  charges: Repository<SubscriptionCharge>,
  money: WorkspaceMoney,
  workspaceId: string,
  month: string,
  payPeriod?: PayPeriodContext | null,
): Promise<SubscriptionMonthStatus> {
  const recorded = await recordedPayments(
    charges,
    money,
    workspaceId,
    periodRangeOfKey(payPeriod, month),
  );
  return {
    currency: money.currency,
    month,
    paidAmount: money.known(roundToScale(recorded.paidAmount)),
    paidCount: [...recorded.counts.values()].reduce((sum, count) => sum + count, 0),
    unpaidAmount: money.known(0),
    unpaidCount: 0,
    paidByCurrency: recorded.paidByCurrency.list(),
    unpaidByCurrency: [],
    items: [...recorded.items.values()],
    ...money.missing(),
  };
}
