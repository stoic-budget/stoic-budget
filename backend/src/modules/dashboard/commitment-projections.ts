import { type EntityManager, In, MoreThanOrEqual, type Repository } from 'typeorm';
import { addMonthsClamped, localDay } from '../../common/recurrence/date-only';
import {
  nextOccurrence,
  nextToMake,
  type RecurrenceRule,
  shiftOffNonWorkingDays,
} from '../../common/recurrence/recurrence';
import type { DashboardCommitmentItem } from '../../contracts';
import { LoanTerms } from '../../entities/loan-terms.entity';
import { type Payable, PayableDirection } from '../../entities/payable.entity';
import type { Subscription, SubscriptionFrequency } from '../../entities/subscription.entity';
import type { SubscriptionCharge } from '../../entities/subscription-charge.entity';
import type { Wallet } from '../../entities/wallet.entity';
import { buildSchedule, type LoanPlanInput, type ScheduleRow } from '../loans/engine/loan-plan';
import { planInputOf } from '../loans/loan-plan-input';
import { amountsByDate } from '../loans/loan-reminder-series';
import {
  occurrenceAt,
  paidAheadDays,
  subscriptionStep,
} from '../subscriptions/charge-calendar.util';

/**
 * Every charge date of a subscription, from its next charge, that falls inside
 * [today, horizonEnd], each on its billing day: a next charge clamped to 28 Feb
 * of a plan billed on the 31st is followed by 31 Mar, not 28 Mar (#1835).
 */
export function projectSubscriptionCharges(
  nextCharge: Date | null,
  schedule: { frequency: SubscriptionFrequency; billingDay?: number | null },
  today: Date,
  horizonEnd: Date,
  maxSteps: number,
): Date[] {
  if (!nextCharge) {
    return [];
  }
  // Each charge is counted from the next-charge date, not stepped from the one
  // before: stepping from 31 Jan through 28 Feb would leave every later charge
  // on the 28th. A date left in the past rolls forward to the next real one.
  const charges: Date[] = [];
  for (
    let index = firstIndexFrom(nextCharge, schedule.frequency, today);
    charges.length < maxSteps;
    index += 1
  ) {
    const charge = occurrenceAt(nextCharge, schedule, index);
    if (charge > horizonEnd) break;
    if (charge >= today) charges.push(charge);
  }
  return charges;
}

/** The index of the first charge on or after `today`, however far back the anchor is. */
function firstIndexFrom(anchor: Date, frequency: SubscriptionFrequency, today: Date): number {
  if (anchor >= today) return 0;
  const step = subscriptionStep(frequency);
  const behind =
    step.unit === 'day'
      ? Math.floor((today.getTime() - anchor.getTime()) / (86_400_000 * step.count))
      : Math.floor(
          ((today.getFullYear() - anchor.getFullYear()) * 12 +
            today.getMonth() -
            anchor.getMonth()) /
            step.count,
        );
  // One step short of it at most: the loop above skips what is still before today.
  return Math.max(0, behind - 1);
}

/**
 * The newest bill of each repeating series the workspace owes on (or, with a
 * null direction, is owed too), deleted or not: as for the daily job, a series
 * goes on while its newest occurrence holds the rule, and only clearing the
 * rule (on every occurrence) ends it.
 */
export async function newestRecurringPayables(
  payables: Repository<Payable>,
  workspaceId: string,
  direction: PayableDirection | null = PayableDirection.PAYABLE,
): Promise<Payable[]> {
  const rows: Array<{ id: string }> = await payables.query(
    `SELECT newest."id" FROM (
       SELECT DISTINCT ON (p."series_id") p."id", p."recurrence"
         FROM "payables" p
        WHERE p."workspace_id" = $1 AND p."series_id" IS NOT NULL
          AND ($2::text IS NULL OR p."direction"::text = $2)
        ORDER BY p."series_id", p."occurrence_date" DESC
     ) newest
     WHERE newest."recurrence" IS NOT NULL`,
    [workspaceId, direction],
  );
  if (rows.length === 0) return [];
  return payables
    .createQueryBuilder('payable')
    .withDeleted()
    .where('payable.workspaceId = :workspaceId', { workspaceId })
    .andWhere('payable.id IN (:...ids)', { ids: rows.map(row => row.id) })
    .getMany();
}

/** A series to project: its newest bill and, for a loan's, what its schedule asks for on each date. */
export interface SeriesToProject {
  newest: Payable;
  schedule?: Map<string, number>;
}

/** A loan's schedule by payment date: what each bill asks for, and the interest part of it. */
export interface LoanSchedule {
  amounts: Map<string, number>;
  interest: Map<string, number>;
  rows: ScheduleRow[];
  paymentDay: number;
  /** The terms as the engine takes them, to work out what is left from the real balance. */
  input: LoanPlanInput;
  /** The loan account; null when it is not loaded. */
  wallet: Wallet | null;
}

/**
 * The schedules of these loan accounts that still have terms, read in one
 * query; with `walletIds` null, of every loan of the workspace.
 */
export async function loanSchedules(
  manager: EntityManager,
  workspaceId: string,
  walletIds: readonly string[] | null,
): Promise<Map<string, LoanSchedule>> {
  if (walletIds?.length === 0) return new Map();
  const where = walletIds ? { workspaceId, walletId: In([...walletIds]) } : { workspaceId };
  const terms = await manager.getRepository(LoanTerms).find({ where, relations: { wallet: true } });
  return new Map(
    terms.map(loan => {
      const currency = loan.wallet?.currency;
      const input = planInputOf(loan, currency);
      const rows = buildSchedule(input).rows;
      const interest = new Map(rows.map(row => [row.date, row.interest]));
      return [
        loan.walletId,
        {
          amounts: amountsByDate(rows, currency),
          interest,
          rows,
          paymentDay: loan.paymentDay,
          input,
          wallet: loan.wallet ?? null,
        },
      ];
    }),
  );
}

/**
 * The newest bill of each repeating series (`newestRecurringPayables`), each
 * loan's with its loan's schedule: the bills of a loan follow it (#1123), the
 * last one taking the whole balance, so the newest bill's amount does not
 * stand for the ones to come.
 */
export async function seriesToProject(
  payables: Repository<Payable>,
  workspaceId: string,
  direction: PayableDirection | null = PayableDirection.PAYABLE,
): Promise<SeriesToProject[]> {
  const series = await newestRecurringPayables(payables, workspaceId, direction);
  const walletIds = [...new Set(series.flatMap(newest => newest.loanWalletId ?? []))];
  const schedules = await loanSchedules(payables.manager, workspaceId, walletIds);
  return series.map(newest => withSchedule(newest, schedules));
}

/** A series' newest bill with its loan's schedule amounts, when it has one. */
export function withSchedule(
  newest: Payable,
  schedules: ReadonlyMap<string, LoanSchedule>,
): SeriesToProject {
  const loan = newest.loanWalletId ? schedules.get(newest.loanWalletId) : undefined;
  return loan ? { newest, schedule: loan.amounts } : { newest };
}

/**
 * The occurrences of a series not made yet, inside [today, horizonEnd]: the
 * dates the job will make (`nextToMake`), at the series amount (a loan's at
 * what its `schedule` asks for on the date), moved off
 * weekends as the rule says (public holidays are not looked up here; the bill
 * made later is). The one an upgraded series missed is owed already, so it
 * lands on today, overdue, like any overdue bill. `occurrenceDate` is the day
 * the rule gives, before the move.
 */
export function projectedOccurrences(
  newest: Payable,
  today: Date,
  horizonEnd: Date,
  schedule?: Map<string, number>,
): Array<{ date: string; occurrenceDate: string; amount: number; isOverdue: boolean }> {
  const rule = newest.recurrence as RecurrenceRule | null;
  if (!(rule && newest.occurrenceDate)) return [];
  const from = localDay(today);
  const to = localDay(horizonEnd);
  const amount = Number(newest.baseAmount ?? newest.amount);
  const items: Array<{ date: string; occurrenceDate: string; amount: number; isOverdue: boolean }> =
    [];
  const after = String(newest.occurrenceDate).slice(0, 10);
  let day = nextToMake(rule, after, from, newest.catchUpOnce);
  while (day) {
    const due = shiftOffNonWorkingDays(day, rule.shift);
    if (due > to) break;
    items.push({
      date: due < from ? from : due,
      occurrenceDate: day,
      amount: schedule?.get(day) ?? amount,
      isOverdue: due < from,
    });
    day = nextOccurrence(rule, day);
  }
  return items;
}

/**
 * Every charge each active subscription will raise inside the window, less
 * the ones already paid ahead: such a payment has left the account and the
 * next charge date stays put, so projecting it takes the money twice (#601).
 * Paid ahead by the rule the budget reserve uses (`paidAheadDays`).
 */
export async function subscriptionCommitments(input: {
  charges: Repository<SubscriptionCharge>;
  workspaceId: string;
  subscriptions: Subscription[];
  window: { today: Date; horizonEnd: Date; maxSteps: number };
  nextChargeOf: (subscription: Subscription) => Date | null;
  amountOf: (subscription: Subscription) => Promise<number>;
}): Promise<DashboardCommitmentItem[]> {
  const { subscriptions, window } = input;
  if (subscriptions.length === 0) return [];
  const paid = paidAheadDays(
    await input.charges.find({
      where: {
        workspaceId: input.workspaceId,
        subscriptionId: In(subscriptions.map(subscription => subscription.id)),
        // 19 months back: the charge before a coming one is among them, an annual one paid early too.
        chargeDate: MoreThanOrEqual(
          addMonthsClamped(localDay(window.today), -19) as unknown as Date,
        ),
      },
      select: { subscriptionId: true, expectedDate: true, chargeDate: true },
    }),
    subscriptions,
    localDay(window.today),
  );
  const items: DashboardCommitmentItem[] = [];
  for (const subscription of subscriptions) {
    const amount = await input.amountOf(subscription);
    if (amount === 0) continue;
    const charges = projectSubscriptionCharges(
      input.nextChargeOf(subscription),
      subscription,
      window.today,
      window.horizonEnd,
      window.maxSteps,
    );
    for (const chargeDate of charges) {
      const date = localDay(chargeDate);
      if (paid.get(subscription.id)?.has(date)) continue;
      items.push({
        date,
        label: subscription.vendorName,
        amount,
        source: 'subscription',
        sourceId: subscription.id,
        isOverdue: false,
      });
    }
  }
  return items;
}
