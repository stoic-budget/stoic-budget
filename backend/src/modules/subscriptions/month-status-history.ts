import type { Repository } from 'typeorm';
import { roundToScale } from '../../common/utils/money.util';
import { rateGaps } from '../../common/utils/rate-gaps';
import type { PayPeriodContext, SubscriptionMonthStatus } from '../../contracts';
import type { MissingRate } from '../../contracts/money/rated';
import type { SubscriptionCharge } from '../../entities/subscription-charge.entity';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { rateOrNull } from '../exchange-rates/rate-lookup';
import {
  type DateRange,
  periodKeyAt,
  periodRangeAt,
  periodRangeOfKey,
} from '../pay-period/pay-period-dates';
import { recordedPayments } from './recorded-payments';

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
