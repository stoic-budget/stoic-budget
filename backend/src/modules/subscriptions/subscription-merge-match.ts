import type { Subscription } from '../../entities/subscription.entity';
import { settledDateOf, subscriptionStep } from './charge-calendar.util';

/** A payment and the day (YYYY-MM-DD) it was made. */
export interface DatedPayment {
  id: string;
  day: string;
}

export interface PaymentMatches {
  /** Bank payment id → the one hand-recorded payment it is. */
  pairs: Map<string, string>;
  /** Bank payments that could be a hand-recorded one, with no telling which. */
  unclear: Set<string>;
}

/** A bank posts a payment a few days after the date on its receipt. */
const POSTING_DAYS = 3;
const DAY = 86_400_000;

const daysApart = (a: DatedPayment, b: DatedPayment) =>
  Math.abs(Date.parse(a.day) - Date.parse(b.day)) / DAY;

type PricedPayment = DatedPayment & { amount: number; currency: string };

/** At another price in one currency; in two currencies amounts say nothing. */
const pricedApart = (a: PricedPayment, b: PricedPayment) =>
  a.currency === b.currency && Number(a.amount) !== Number(b.amount);

/**
 * Enough to let one of two matched payments go: a few days apart, and one
 * amount unless the currencies differ. Settling the same scheduled charge is
 * not, when a record a person typed in would be lost with it.
 */
export function surelySame(a: PricedPayment, b: PricedPayment): boolean {
  return daysApart(a, b) <= POSTING_DAYS && !pricedApart(a, b);
}

/** Matched by the schedule alone, at another price: too little to write the one over the other. */
export function hardlySame(a: PricedPayment, b: PricedPayment): boolean {
  return daysApart(a, b) > POSTING_DAYS && pricedApart(a, b);
}

/**
 * Which hand-recorded payments are which bank payments: the two settle the same
 * scheduled charge and are at most half a period apart, or lie a few days apart when the schedule's halfway point
 * falls between them. Amounts are not compared, since a dollar plan is charged
 * in shekels. A pair is made only when each is the other's single match;
 * anything else is unclear and left to the person.
 */
export function matchHandPayments(
  bank: DatedPayment[],
  byHand: DatedPayment[],
  subscription: Pick<Subscription, 'nextChargeDate' | 'lastChargeDate' | 'frequency'>,
): PaymentMatches {
  const schedule = {
    nextChargeDate: subscription.nextChargeDate ?? subscription.lastChargeDate,
    frequency: subscription.frequency,
  };
  const step = subscriptionStep(subscription.frequency);
  const halfPeriod = (step.unit === 'day' ? step.count : step.count * 30) / 2;
  const settled = (payment: DatedPayment) => String(settledDateOf(schedule, payment.day));
  const same = (a: DatedPayment, b: DatedPayment) =>
    daysApart(a, b) <= POSTING_DAYS || (daysApart(a, b) <= halfPeriod && settled(a) === settled(b));

  const pairs = new Map<string, string>();
  const unclear = new Set<string>();
  for (const payment of bank) {
    const candidates = byHand.filter(hand => same(payment, hand));
    if (candidates.length === 0) continue;
    const [only] = candidates;
    if (candidates.length === 1 && bank.filter(other => same(other, only)).length === 1) {
      pairs.set(payment.id, only.id);
    } else {
      unclear.add(payment.id);
    }
  }
  return { pairs, unclear };
}
