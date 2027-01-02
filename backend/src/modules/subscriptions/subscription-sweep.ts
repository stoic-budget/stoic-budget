import { LessThanOrEqual, type Repository } from 'typeorm';
import { keepByOwnDay } from '../../common/utils/workspace-clock.util';
import { STANDARD_WORKSPACE } from '../../common/workspaces/version-workspaces';
import { addDays, formatDay, toDay } from '../../contracts/money/day';
import { Subscription, SubscriptionStatus } from '../../entities/subscription.entity';

/** The charge day of a `date` column: a string at runtime, whatever the entity says. */
const chargeDay = (subscription: Subscription): string =>
  toDay(subscription.nextChargeDate as Date);

/**
 * Active subscriptions charging from the workspace's today through `days` days on, across
 * workspaces: the query reaches the furthest-ahead zone, each row is then judged on its own day.
 */
export async function chargingSoon(
  repository: Repository<Subscription>,
  days: number,
): Promise<Subscription[]> {
  const found = await repository.find({
    where: {
      status: SubscriptionStatus.ACTIVE,
      nextChargeDate: LessThanOrEqual(addDays(formatDay(new Date()), days + 1) as unknown as Date),
      workspace: STANDARD_WORKSPACE,
    },
  });
  return keepByOwnDay(
    repository,
    found.filter(sub => sub.nextChargeDate),
    (sub, today) => chargeDay(sub) >= today && chargeDay(sub) <= addDays(today, days),
  );
}

/**
 * Active subscriptions whose charge day is over, each against its own workspace's day. Not one due
 * today: until the day ends its charge is still to come, in the feed, the reminder and the forecast.
 */
export async function chargeDayReached(
  repository: Repository<Subscription>,
): Promise<Subscription[]> {
  const found = await repository.find({
    where: {
      status: SubscriptionStatus.ACTIVE,
      // No zone is more than a day ahead of UTC: a charge after the UTC day is over nowhere yet.
      nextChargeDate: LessThanOrEqual(formatDay(new Date()) as unknown as Date),
      workspace: STANDARD_WORKSPACE,
    },
  });
  return keepByOwnDay(
    repository,
    found,
    (sub, today) => !!sub.nextChargeDate && chargeDay(sub) < today,
  );
}
