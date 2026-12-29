import { roundToScale } from '../../common/utils/money.util';
import type { PayPeriodContext } from '../../contracts';
import { type Subscription, SubscriptionFrequency } from '../../entities/subscription.entity';
import { goalMonthly, paidThisMonth } from '../goals/goal-instalments';
import type { GoalsService } from '../goals/goals.service';
import { dayKey } from '../pay-period/pay-period-dates';
import { columnDay, occurrenceAt } from './charge-calendar.util';

const CHARGES_PER_YEAR: Record<SubscriptionFrequency, number> = {
  weekly: 52,
  biweekly: 26,
  monthly: 12,
  quarterly: 4,
  semiannual: 2,
  annual: 1,
};

/** What one charge comes to over a year at its frequency. */
export const annualCost = (amount: number, frequency: SubscriptionFrequency): number =>
  amount * CHARGES_PER_YEAR[frequency];

export const PRICE_CHANGE_THRESHOLD = 0.05;

export interface PriceChange {
  previous: number;
  current: number;
  /** Per charge, signed. */
  delta: number;
  /** Over a year at the subscription's frequency, signed. */
  yearlyDelta: number;
  detectedAt: string;
}

/** The change worth telling the user about, or null when the price moved less than 5%. */
export function describePriceChange(
  previous: number,
  current: number,
  frequency: SubscriptionFrequency,
  now = new Date(),
): PriceChange | null {
  if (!(previous > 0 && current > 0)) return null;
  if (Math.abs(current - previous) / previous <= PRICE_CHANGE_THRESHOLD) return null;
  const delta = roundToScale(current - previous);
  const perYear = CHARGES_PER_YEAR[frequency];
  return {
    previous,
    current,
    delta,
    yearlyDelta: roundToScale(delta * perYear),
    detectedAt: now.toISOString(),
  };
}

/**
 * Whether the two charges that settle a price are in the plan's own currency: 37 ILS is
 * no new price for a 10 USD plan. A charge that names no currency is read as the plan's.
 */
export function pricedIn(
  charges: Array<{ currency?: string | null }>,
  currency: string | null | undefined,
): boolean {
  const own = currency?.trim().toUpperCase();
  return charges
    .slice(-2)
    .every(charge => !(own && charge.currency) || charge.currency.trim().toUpperCase() === own);
}

/** Months between two dates, at least one so a brand-new counter does not divide by zero. */
export function monthsBetween(from: Date, to: Date): number {
  const months =
    (to.getFullYear() - from.getFullYear()) * 12 +
    (to.getMonth() - from.getMonth()) +
    (to.getDate() - from.getDate()) / 30;
  return Math.max(1, months);
}

export function monthlyCost(amount: number, frequency: SubscriptionFrequency): number {
  switch (frequency) {
    case 'weekly':
      return amount * 4.33;
    case 'biweekly':
      return (amount * 4.33) / 2;
    case 'quarterly':
      return amount / 3;
    case 'semiannual':
      return amount / 6;
    case 'annual':
      return amount / 12;
    default:
      return amount;
  }
}

/** What one use costs: everything paid since the counter started, over the taps. Null until the first tap. */
export function costPerUse(
  sub: Pick<Subscription, 'amount' | 'frequency' | 'usageCount' | 'usageSince'>,
  now = new Date(),
): number | null {
  if (!(sub.usageCount && sub.usageSince)) return null;
  const paid =
    monthlyCost(Number(sub.amount), sub.frequency) * monthsBetween(new Date(sub.usageSince), now);
  return roundToScale(paid / sub.usageCount);
}

/** Charges far enough apart to save up for: a fund for each is a savings goal. */
export const SINKING_FUND_FREQUENCIES: SubscriptionFrequency[] = [
  SubscriptionFrequency.QUARTERLY,
  SubscriptionFrequency.SEMIANNUAL,
  SubscriptionFrequency.ANNUAL,
];

/** A sinking-fund goal as its plan sees it: what is left, what this month brought in, and by when. */
export interface SinkingGoal {
  left: number;
  paid: number;
  targetDate: string | null;
}

/**
 * The workspace's today and its month rule, which the goal plan counts months
 * by, and the sinking-fund goals of the rows at hand by goal id.
 */
export interface SetAsideClock {
  now: Date;
  payPeriod?: PayPeriodContext | null;
  goals?: Map<string, SinkingGoal>;
}

/** The goals the rows save into, with what each still needs; none when no row has one. */
export async function sinkingGoals(
  goals: Pick<GoalsService, 'findAll'> | undefined,
  workspaceId: string,
  rows: Pick<Subscription, 'sinkingGoalId'>[],
  { now, payPeriod }: SetAsideClock,
): Promise<Map<string, SinkingGoal> | undefined> {
  if (!(goals && rows.some(row => row.sinkingGoalId))) return undefined;
  const all = await goals.findAll(workspaceId);
  const paid = await paidThisMonth(goals, workspaceId, now, payPeriod);
  return new Map(
    all.map(goal => [
      goal.id,
      {
        left: Math.max(goal.targetAmount - (goal.currentAmount ?? 0), 0),
        paid: paid.get(goal.id) ?? 0,
        targetDate: goal.targetDate,
      },
    ]),
  );
}

/**
 * Monthly amount to set aside so the next charge is covered by its date: what
 * is left over the months to go, the current one counted, as the savings goal
 * counts them. Once a goal is linked, its target, savings and date decide, so
 * the card, the list and the goal show one figure. No date, no figure.
 */
export function monthlySetAside(
  sub: Pick<Subscription, 'amount' | 'nextChargeDate' | 'sinkingGoalId'>,
  { now, payPeriod, goals }: SetAsideClock,
): number | null {
  const goal = sub.sinkingGoalId ? goals?.get(sub.sinkingGoalId) : undefined;
  // A `date` column comes back from TypeORM as a string.
  const next = sub.nextChargeDate;
  const chargeDay = typeof next === 'string' ? String(next).slice(0, 10) : next && dayKey(next);
  const day = goal ? goal.targetDate : chargeDay;
  if (!day) return null;
  const money = { remaining: goal ? goal.left : Number(sub.amount), paid: goal?.paid ?? 0 };
  return roundToScale(goalMonthly(money, day, now, payPeriod).perMonth);
}

/**
 * The charge a new savings goal saves for: the first one after `today`. On its own day a charge
 * is due now, so the goal saves for the one after it (#2104). No date, no charge.
 */
export function chargeToSaveFor(
  sub: Pick<Subscription, 'nextChargeDate' | 'frequency' | 'billingDay'>,
  today: Date,
): string | null {
  if (!sub.nextChargeDate) return null;
  const anchor = columnDay(new Date(sub.nextChargeDate));
  for (let index = 0, day = dayKey(today); index < 1000; index++) {
    const charge = dayKey(occurrenceAt(anchor, sub, index));
    if (charge > day) return charge;
  }
  return null;
}

/** A row with the figures it carries besides its columns: cost per use and the set-aside. */
export function withFigures<T extends Subscription>(row: T, clock: SetAsideClock, now?: Date) {
  const savedUpFor = SINKING_FUND_FREQUENCIES.includes(row.frequency);
  return Object.assign(row, {
    costPerUse: costPerUse(row, now),
    monthlySetAside: savedUpFor ? monthlySetAside(row, clock) : null,
  });
}

/** A charge to save up for, with the monthly amount that covers it by its date. */
export const sinkingFundRow = (sub: Subscription, clock: SetAsideClock) => ({
  subscriptionId: sub.id,
  vendorName: sub.vendorName,
  amount: Number(sub.amount),
  currency: sub.currency,
  frequency: sub.frequency,
  nextChargeDate: sub.nextChargeDate,
  monthlySetAside: monthlySetAside(sub, clock),
  goalId: sub.sinkingGoalId,
});

const PLAN_WORDS =
  /\b(premium|plus|pro|basic|family|standard|annual|yearly|monthly|plan|subscription|подписка|премиум)\b/giu;

/** Groups rows that look like the same service: by domain when known, else by the name without plan words. */
export function vendorKey(sub: Pick<Subscription, 'vendorName' | 'vendorDomain'>): string {
  if (sub.vendorDomain) return `domain:${sub.vendorDomain.toLowerCase().replace(/^www\./, '')}`;
  const name = (sub.vendorName ?? '')
    .toLowerCase()
    .replace(PLAN_WORDS, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .join(' ');
  return `name:${name}`;
}

export interface DuplicateGroup<T> {
  key: string;
  items: T[];
}

/** Active or detected rows that share a vendor key: two plans, two cards, two members. */
export function findDuplicateGroups<
  T extends Pick<Subscription, 'vendorName' | 'vendorDomain' | 'status'>,
>(subs: T[]): DuplicateGroup<T>[] {
  const groups = new Map<string, T[]>();
  for (const sub of subs) {
    if (sub.status !== 'active' && sub.status !== 'detected') continue;
    const key = vendorKey(sub);
    groups.set(key, [...(groups.get(key) ?? []), sub]);
  }
  return [...groups.entries()]
    .filter(([, items]) => items.length > 1)
    .map(([key, items]) => ({ key, items }));
}
