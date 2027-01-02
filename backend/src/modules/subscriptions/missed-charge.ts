import { Between, type Repository } from 'typeorm';
import { type Subscription, SubscriptionRiskStatus } from '../../entities/subscription.entity';
import type { SubscriptionCharge } from '../../entities/subscription-charge.entity';
import { localDay } from '../budgets/budget-period.util';
import { chargeAt, columnDay, nextChargeOf } from './charge-calendar.util';

const DAY = 24 * 60 * 60 * 1000;
/** How early a payment may come before its due date and still count for it. */
const EARLY_DAYS = 14;

/**
 * Moves a subscription past a due date that came and went without a booked
 * charge, and says whether its payments are on time.
 *
 * Today's payment usually shows up days later, so today's date is not judged:
 * the one before it is, which has had a whole cycle for its payment to come.
 * "Missing charge" means nothing was charged from a little before that date up
 * to today (two weeks, half a cycle for a weekly one); a charge in that window
 * clears it. Only a subscription whose payments link themselves (it has a
 * payee rule) is judged: for the others — confirmed from detection, or paid
 * by date only — no linked charge says nothing about the money. A price
 * change is left as it is. False when there is no date.
 */
export async function advancePastDue(
  subscription: Subscription,
  charges: Repository<SubscriptionCharge>,
): Promise<boolean> {
  const due = subscription.nextChargeDate;
  if (!due) return false;
  // The column's day ("2026-11-10" reads as midnight UTC), not the machine's: west of UTC it is the day before.
  const dueDate = columnDay(new Date(due));
  subscription.lastChargeDate = due;
  subscription.nextChargeDate = nextChargeOf(dueDate, subscription);

  const judged =
    subscription.riskStatus === SubscriptionRiskStatus.NONE ||
    subscription.riskStatus === SubscriptionRiskStatus.MISSING_CHARGE;
  const own = { workspaceId: subscription.workspaceId, subscriptionId: subscription.id };
  if (!(judged && (await linksItself(charges, own)))) {
    return true;
  }
  const previous = chargeAt(dueDate, subscription.frequency, -1);
  const cycleDays = Math.round((dueDate.getTime() - previous.getTime()) / DAY);
  const from = new Date(previous);
  from.setDate(from.getDate() - Math.min(EARLY_DAYS, Math.floor(cycleDays / 2)));
  const until = new Date(dueDate.getTime() - DAY);
  const charged = await charges.exists({ where: { ...own, chargeDate: Between(from, until) } });
  subscription.riskStatus = charged
    ? SubscriptionRiskStatus.NONE
    : SubscriptionRiskStatus.MISSING_CHARGE;
  return true;
}

/**
 * Brings every past-due subscription up to date: one the job did not reach for
 * several cycles moves past them all at once, up to the first charge whose day
 * is not over on its workspace's calendar (`todayOf`), so a charge due today
 * stays. A row that fails does not keep the others from moving.
 */
export async function rollForward(
  pastDue: Subscription[],
  subscriptions: Pick<Repository<Subscription>, 'save'>,
  charges: Repository<SubscriptionCharge>,
  todayOf: (subscription: Subscription) => Promise<string>,
  logger: { error: (message: string) => void; log?: (message: string) => void },
): Promise<void> {
  for (const subscription of pastDue) {
    try {
      let moved = false;
      const today = await todayOf(subscription);
      // Bounded, so an absurdly old date cannot hold up the rest; the next run goes on.
      for (let step = 0; step < 600; step++) {
        if (!(await advancePastDue(subscription, charges))) break;
        moved = true;
        // A stepped date is a local midnight: its day is read from its local parts.
        if (localDay(columnDay(new Date(subscription.nextChargeDate as Date))) >= today) break;
      }
      if (moved) await subscriptions.save(subscription);
    } catch (error) {
      logger.error(`Subscription ${subscription.id} not moved on: ${String(error)}`);
    }
  }
  if (pastDue.length > 0) logger.log?.(`Moved on ${pastDue.length} past-due subscription(s)`);
}

/** A charge booked: whatever "missing" said, it came. */
export function chargeArrived(subscription: Subscription): void {
  if (subscription.riskStatus === SubscriptionRiskStatus.MISSING_CHARGE) {
    subscription.riskStatus = SubscriptionRiskStatus.NONE;
  }
}

/** A payee rule exists: the subscription's bank rows are linked as they arrive. */
async function linksItself(
  charges: Repository<SubscriptionCharge>,
  own: { workspaceId: string; subscriptionId: string },
): Promise<boolean> {
  const rules: unknown[] = await charges.manager.query(
    'SELECT 1 FROM subscription_payees WHERE workspace_id = $1 AND subscription_id = $2 LIMIT 1',
    [own.workspaceId, own.subscriptionId],
  );
  return rules.length > 0;
}
