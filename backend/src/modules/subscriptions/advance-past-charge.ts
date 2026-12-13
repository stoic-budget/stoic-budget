import type { EntityManager } from 'typeorm';
import type { Subscription } from '../../entities/subscription.entity';
import { SubscriptionCharge } from '../../entities/subscription-charge.entity';
import { localDay } from '../budgets/budget-period.util';
import * as calendar from './charge-calendar.util';
import { chargeArrived } from './missed-charge';
import { toDay } from './subscription-charge-row';

/** A payment already booked: its day and the charge it settled. */
export interface PaidCharge {
  id?: string;
  chargeDate: Date | string;
  expectedDate: Date | string | null;
}

const DAY = 86_400_000;
const gap = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / DAY;

/** The other payments of a subscription, to tell which charges are settled. */
export function paidCharges(
  manager: EntityManager,
  subscription: Subscription,
  exceptId?: string,
): Promise<PaidCharge[]> {
  return manager
    .getRepository(SubscriptionCharge)
    .find({
      where: { subscriptionId: subscription.id, workspaceId: subscription.workspaceId },
      select: { id: true, chargeDate: true, expectedDate: true },
    })
    .then(rows => rows.filter(row => row.id !== exceptId));
}

/** The charge after `day` on the subscription's schedule. */
function chargeAfter(subscription: Subscription, day: string): string {
  let date = calendar.columnDay(new Date(day));
  do {
    date = calendar.nextChargeOf(date, subscription);
  } while (localDay(date) <= day);
  return localDay(date);
}

/** The schedule's charge before `day`, on the billing day. */
function chargeBefore(subscription: Subscription, day: string): string {
  return localDay(calendar.occurrenceAt(calendar.columnDay(new Date(day)), subscription, -1));
}

/**
 * Whether a charge is settled: a payment booked against it, or a charge from
 * before the subscription was added, which nobody owed. The daily sweep's
 * `lastChargeDate` says nothing about money, so it is not asked.
 */
function settled(subscription: Subscription, day: string, others: PaidCharge[]): boolean {
  const added = subscription.createdAt ? localDay(new Date(subscription.createdAt)) : null;
  if (added && day < added) return true;
  return others.some(other => toDay(other.expectedDate) === day);
}

/**
 * Books a payment against the schedule and answers the charge it settled,
 * the charge row's `expectedDate`. Last charge is the latest payment.
 *
 * A payment before the next charge pays it early (#1361) only when it is
 * strictly nearer that charge than the one before, and the one before is
 * settled: the paid-ahead rule of the budget reserve (`paidAheadDays`). The
 * next charge then becomes the one after it, so it is neither due nor in the
 * forecast. Otherwise the payment settles the earlier charge (late, a tie, or
 * after the daily sweep already moved the date on) and the schedule stays, so
 * the order payments arrive in never moves it twice.
 */
export function advancePastCharge(
  subscription: Subscription,
  chargeDay: string,
  others: PaidCharge[],
): string {
  // A charge came: whatever "missing" said about it is over.
  chargeArrived(subscription);
  const last = toDay(subscription.lastChargeDate);
  if (!last || last < chargeDay) {
    subscription.lastChargeDate = chargeDay as unknown as Date;
  }
  const nearest = String(calendar.settledDateOf(subscription, chargeDay));
  const next = toDay(subscription.nextChargeDate);
  if (!(next && next > chargeDay)) {
    subscription.nextChargeDate = chargeAfter(subscription, chargeDay) as unknown as Date;
    return nearest;
  }
  if (nearest !== next) return nearest;
  const previous = chargeBefore(subscription, next);
  const early =
    gap(chargeDay, next) < gap(chargeDay, previous) && settled(subscription, previous, others);
  if (!early) return previous;
  subscription.nextChargeDate = chargeAfter(subscription, next) as unknown as Date;
  return next;
}

/**
 * A payment made before its charge, removed or moved to another day: the
 * charge it paid early is owed again, so the next charge goes back to it
 * while the schedule stands where that payment moved it and no other payment
 * settles it. A day already past then waits for the daily sweep, like any
 * charge that came without a payment.
 */
export function restoreChargePaidEarly(
  subscription: Subscription,
  removed: PaidCharge,
  others: PaidCharge[],
): void {
  const expected = toDay(removed.expectedDate);
  const paid = toDay(removed.chargeDate);
  if (!(expected && paid && paid < expected)) return;
  if (toDay(subscription.nextChargeDate) !== chargeAfter(subscription, expected)) return;
  if (others.some(other => toDay(other.expectedDate) === expected)) return;
  subscription.nextChargeDate = expected as unknown as Date;
}

/** A new payment, against the subscription's other payments: the charge it settled. */
export async function settleOnSchedule(
  manager: EntityManager,
  subscription: Subscription,
  chargeDay: string,
): Promise<string> {
  return advancePastCharge(subscription, chargeDay, await paidCharges(manager, subscription));
}

/** A payment moved to another day: undo what it paid early, then book it again. */
export async function rebookOnSchedule(
  manager: EntityManager,
  subscription: Subscription,
  charge: PaidCharge & { id: string },
  chargeDay: string,
): Promise<string> {
  const others = await paidCharges(manager, subscription, charge.id);
  restoreChargePaidEarly(subscription, charge, others);
  return advancePastCharge(subscription, chargeDay, others);
}

/** A payment removed: the charge it paid early is owed again. */
export async function unbookFromSchedule(
  manager: EntityManager,
  subscription: Subscription,
  removed: PaidCharge,
): Promise<void> {
  restoreChargePaidEarly(subscription, removed, await paidCharges(manager, subscription));
}
