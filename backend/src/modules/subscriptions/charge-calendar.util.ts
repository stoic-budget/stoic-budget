import { lastDayOf } from '../../common/utils/billing-day.util';
import { type Subscription, SubscriptionFrequency } from '../../entities/subscription.entity';

const bucketOf = (date: Date): number => date.getFullYear() * 12 + date.getMonth();

/**
 * How far one charge of a subscription is from the next: whole days, or whole
 * months clamped to the month's length (the shared recurrence rules' daily
 * and monthly steps).
 */
export function subscriptionStep(frequency: SubscriptionFrequency): {
  unit: 'day' | 'month';
  count: number;
} {
  switch (frequency) {
    case SubscriptionFrequency.WEEKLY:
      return { unit: 'day', count: 7 };
    case SubscriptionFrequency.BIWEEKLY:
      return { unit: 'day', count: 14 };
    case SubscriptionFrequency.MONTHLY:
      return { unit: 'month', count: 1 };
    case SubscriptionFrequency.QUARTERLY:
      return { unit: 'month', count: 3 };
    case SubscriptionFrequency.SEMIANNUAL:
      return { unit: 'month', count: 6 };
    case SubscriptionFrequency.ANNUAL:
      return { unit: 'month', count: 12 };
  }
}

/** A plan's interval, and the day of the month it is billed on when it has one. */
type Schedule = { frequency: SubscriptionFrequency; billingDay?: number | null };

const scheduleOf = (schedule: SubscriptionFrequency | Schedule): Schedule =>
  typeof schedule === 'string' ? { frequency: schedule } : schedule;

/** ~380 years of weekly charges: only a corrupt row can reach this. */
const MAX_STEPS = 20000;

/** Ten years: callers ask for a year at most, the cap only bounds the array. */
const MAX_MONTHS = 120;

/**
 * The n-th charge after the anchor date.
 *
 * Addressed by index rather than by repeatedly adding an interval, because
 * `Date.setMonth` overflows: stepping month by month from Jan 31 yields Mar 3
 * and skips February entirely, which would punch a hole in the calendar for
 * every subscription billed on the 29th-31st. Here the day is clamped to the
 * length of the target month instead, so a monthly subscription charges in
 * every month and an annual one on Feb 29 falls back to Feb 28.
 */
export function chargeAt(anchor: Date, frequency: SubscriptionFrequency, index: number): Date {
  const step = subscriptionStep(frequency);
  if (step.unit === 'day') {
    const byDays = new Date(anchor);
    byDays.setDate(byDays.getDate() + step.count * index);
    return byDays;
  }

  const target = bucketOf(anchor) + step.count * index;
  const year = Math.floor(target / 12);
  const month = target % 12;
  // Day 0 of the next month is the last day of this one.
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(anchor.getDate(), daysInMonth));
}

/**
 * How many charges of one subscription land in each of the next `months`
 * calendar months, starting with the month `from` falls in.
 *
 * Deliberately not `monthlyCost` (subscription-insights.util): that smears an annual
 * charge across twelve months, while a calendar has to place it in the single
 * month it is actually billed. A weekly subscription lands 4 or 5 times
 * depending on the month, which is exactly what the calendar should show.
 */
export function projectMonthlyCharges(
  nextChargeDate: Date | null,
  frequency: SubscriptionFrequency,
  from: Date,
  months: number,
): number[] {
  const span = months <= MAX_MONTHS ? Math.max(0, months) : MAX_MONTHS;
  const buckets = new Array<number>(span).fill(0);
  if (!nextChargeDate || span <= 0) return buckets;

  const anchor = columnDay(nextChargeDate);
  if (Number.isNaN(anchor.getTime())) return buckets;

  const first = bucketOf(from);
  const last = first + span - 1;

  // Starts at index 0 so a stale nextChargeDate (the daily cron has not rolled
  // it forward yet) is caught up rather than dropped.
  for (let index = 0; index < MAX_STEPS; index += 1) {
    const bucket = bucketOf(chargeAt(anchor, frequency, index));
    if (bucket > last) break;
    if (bucket >= first) buckets[bucket - first] += 1;
  }

  return buckets;
}

/**
 * The charges of one subscription in a month (the calendar month `today` falls
 * in unless `month` names the workspace's own), split by date: before today
 * counts as paid, today and after it as still to pay. `month` runs from the local
 * midnight of its first day to that of its last.
 *
 * Walks back from the next charge as well as forward, because the daily cron
 * has already rolled `nextChargeDate` past the charges made earlier this month.
 * Steps land on the billing day, not on a next charge clamped to a short month.
 *
 * `settled` names the charges payments settled (`YYYY-MM-DD`, one per charge):
 * they are left out of both counts (see `openCharges`).
 */
export function splitMonthCharges(
  nextChargeDate: Date | null,
  schedule: SubscriptionFrequency | Schedule,
  today: Date,
  month: { start: Date; end: Date } = {
    start: new Date(today.getFullYear(), today.getMonth(), 1),
    end: new Date(today.getFullYear(), today.getMonth() + 1, 0),
  },
  settled: readonly string[] = [],
): { paid: number; unpaid: number } {
  const split = { paid: 0, unpaid: 0 };
  if (!nextChargeDate) return split;

  const anchor = columnDay(nextChargeDate);
  if (Number.isNaN(anchor.getTime())) return split;

  const first = new Date(month.start.getFullYear(), month.start.getMonth(), month.start.getDate());
  const afterLast = new Date(
    month.end.getFullYear(),
    month.end.getMonth(),
    month.end.getDate() + 1,
  );
  // Today's charge is still to come until the day is over, as on the dashboard (#2104).
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const charges: Date[] = [];

  const plan = scheduleOf(schedule);
  for (let index = -1; index > -MAX_STEPS; index -= 1) {
    const charge = occurrenceAt(anchor, plan, index);
    if (charge < first) break;
    if (charge < afterLast) charges.push(charge);
  }
  // Forward from the anchor itself; a stale one in an earlier month is caught up.
  for (let index = 0; index < MAX_STEPS; index += 1) {
    const charge = occurrenceAt(anchor, plan, index);
    if (charge >= afterLast) break;
    if (charge >= first) charges.push(charge);
  }

  const settledHere = settled.filter(day => {
    const at = localDayOf(day);
    return at >= first && at < afterLast;
  });
  for (const charge of openCharges(charges, settledHere)) {
    if (charge < startOfToday) split.paid += 1;
    else split.unpaid += 1;
  }
  return split;
}

/**
 * The charges no payment settled. A settled day off the schedule (the plan's
 * date or interval was changed after the payment) settles the nearest charge
 * left, so what was paid is not asked for again on the new day.
 */
function openCharges(charges: Date[], settled: readonly string[]): Date[] {
  const open = new Map(charges.map(charge => [dayKey(charge), charge]));
  const offSchedule = settled.filter(day => !open.delete(day));
  for (const day of offSchedule) {
    const at = localDayOf(day).getTime();
    const distance = (charge: Date) => Math.abs(charge.getTime() - at);
    const [nearest] = [...open.values()].sort((a, b) => distance(a) - distance(b));
    if (nearest) open.delete(dayKey(nearest));
  }
  return [...open.values()];
}

/**
 * How many charges of one subscription fall between two days, both included,
 * stepping from its next charge on its billing day, less the ones in `paid`
 * (`YYYY-MM-DD` days already covered by a payment made ahead of them). A
 * `date` column arrives as `YYYY-MM-DD` and is read as that local day.
 */
export function countChargesBetween(
  nextChargeDate: Date | string | null,
  schedule: SubscriptionFrequency | Schedule,
  from: Date,
  to: Date,
  paid: ReadonlySet<string> = new Set(),
): number {
  if (!nextChargeDate) return 0;
  const anchor =
    typeof nextChargeDate === 'string'
      ? localDayOf(nextChargeDate)
      : new Date(nextChargeDate.getFullYear(), nextChargeDate.getMonth(), nextChargeDate.getDate());
  if (Number.isNaN(anchor.getTime())) return 0;
  const first = new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime();
  const last = new Date(to.getFullYear(), to.getMonth(), to.getDate()).getTime();

  let count = 0;
  const plan = scheduleOf(schedule);
  for (let index = 0; index < MAX_STEPS; index += 1) {
    const charge = occurrenceAt(anchor, plan, index);
    const at = charge.getTime();
    if (at > last) break;
    if (at >= first && !paid.has(dayKey(charge))) count += 1;
  }
  return count;
}

export function columnDay(date: Date): Date {
  // The service passes `new Date('YYYY-MM-DD')`, midnight UTC: there the day is the
  // UTC one. Any other Date already holds it in its local parts.
  return date.getTime() % 86_400_000 === 0 ? localDayOf(date.toISOString()) : date;
}

function localDayOf(value: string): Date {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  return new Date(year, (month || 1) - 1, day || 1);
}

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

/**
 * The scheduled charge a payment on `chargeDay` settles: the occurrence of the
 * schedule running through the subscription's next charge that lies nearest to
 * it. A payment a few days early still settles the next charge; one dated a
 * period back, such as a receipt added late, settles that period's charge, so
 * the next one stays owed and reserved. Without a schedule it is the day itself.
 */
export function settledDateOf(
  subscription: {
    nextChargeDate: Date | string | null;
    frequency: SubscriptionFrequency;
    billingDay?: number | null;
  },
  chargeDay: Date | string,
): Date {
  const next = subscription.nextChargeDate;
  if (!next) return chargeDay as unknown as Date;
  const anchor = localDayOf(next instanceof Date ? next.toISOString() : String(next));
  const target = dayOf(chargeDay).getTime();
  const step = target < anchor.getTime() ? -1 : 1;
  let best = anchor;
  for (let index = step; Math.abs(index) < MAX_STEPS; index += step) {
    const occurrence = occurrenceAt(anchor, subscription, index);
    if (Math.abs(occurrence.getTime() - target) >= Math.abs(best.getTime() - target)) break;
    best = occurrence;
  }
  return dayKey(best) as unknown as Date;
}

/**
 * The schedule's charge `index` steps from `anchor`, back on the billing day
 * when the anchor was clamped to a short month: the charge before 28 Feb of a
 * plan billed on the 31st is 31 Jan, not 28 Jan.
 */
export function occurrenceAt(
  anchor: Date,
  subscription: { frequency: SubscriptionFrequency; billingDay?: number | null },
  index: number,
): Date {
  const occurrence = chargeAt(anchor, subscription.frequency, index);
  const billingDay = subscription.billingDay;
  if (subscriptionStep(subscription.frequency).unit === 'day' || !billingDay) return occurrence;
  const year = occurrence.getFullYear();
  const month = occurrence.getMonth();
  return new Date(year, month, Math.min(billingDay, lastDayOf(year, month)));
}

/**
 * The charge after `date`: whole days, or whole months on the billing day,
 * clamped to a shorter month and back on the 31st the month after (31 Jan,
 * 28 Feb, 31 Mar), not drifting to the 28th for good.
 */
export function nextChargeAfter(
  date: Date,
  frequency: SubscriptionFrequency,
  billingDay: number | null,
): Date {
  const step = subscriptionStep(frequency);
  if (step.unit === 'day' || billingDay === null) {
    return chargeAt(date, frequency, 1);
  }
  const target = bucketOf(date) + step.count;
  const year = Math.floor(target / 12);
  const month = target % 12;
  return new Date(year, month, Math.min(billingDay, lastDayOf(year, month)));
}

/**
 * The charge after `date` for a subscription row, on its billing day. A row
 * without one (an old backup) takes the day it is on, not the clamp, and
 * keeps it from now on.
 */
export function nextChargeOf(
  date: Date,
  sub: Pick<Subscription, 'frequency' | 'billingDay'>,
): Date {
  sub.billingDay ??= date.getDate();
  return nextChargeAfter(date, sub.frequency, sub.billingDay);
}

const dayOf = (value: Date | string): Date =>
  value instanceof Date ? localDayOf(dayKey(value)) : localDayOf(String(value));

/**
 * Whether a payment settled its charge ahead of time: by the same rule that
 * books a payment, the charge nearest to its day is this one. Not a past
 * period's payment, even posted a day late, that a schedule which had already
 * moved on recorded against the next charge (#608).
 */
export function paidAhead(
  charge: { chargeDate: Date | string; expectedDate: Date | string | null },
  frequency: SubscriptionFrequency,
): boolean {
  if (!charge.expectedDate) return false;
  const expected = dayKey(dayOf(charge.expectedDate));
  const settled = settledDateOf({ nextChargeDate: expected, frequency }, charge.chargeDate);
  return String(settled) === expected;
}

/**
 * Per subscription, the days of its charges from `today` on already paid
 * ahead. A payment nearest a coming charge counts only once the charge before
 * it was paid too: without that it is the earlier charge's late payment, not
 * an early one, the rule the payday planner uses. `charges` hold the recent
 * payments, 19 months back, so that earlier charge's is among them (an
 * annual one paid up to half a year early included).
 */
export function paidAheadDays(
  charges: Array<{
    subscriptionId: string;
    chargeDate: Date | string;
    expectedDate: Date | string | null;
  }>,
  subscriptions: Array<{ id: string; frequency: SubscriptionFrequency }>,
  today: string,
): Map<string, Set<string>> {
  const days = new Map<string, Set<string>>();
  for (const charge of charges) {
    const subscription = subscriptions.find(row => row.id === charge.subscriptionId);
    if (!(charge.expectedDate && dayKey(dayOf(charge.expectedDate)) >= today)) continue;
    if (!(subscription && paidAhead(charge, subscription.frequency))) continue;
    const expected = dayKey(dayOf(charge.expectedDate));
    const before = dayKey(chargeAt(dayOf(expected), subscription.frequency, -1));
    const settles = (other: (typeof charges)[number]) =>
      String(
        settledDateOf(
          { nextChargeDate: expected, frequency: subscription.frequency },
          other.chargeDate,
        ),
      ) === before;
    if (
      !charges.some(
        other =>
          other !== charge && other.subscriptionId === charge.subscriptionId && settles(other),
      )
    )
      continue;
    const paid = days.get(charge.subscriptionId) ?? new Set<string>();
    paid.add(String(charge.expectedDate).slice(0, 10));
    days.set(charge.subscriptionId, paid);
  }
  return days;
}
