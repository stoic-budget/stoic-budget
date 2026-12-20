import { In, type Repository } from 'typeorm';
import { type Subscription, SubscriptionStatus } from '../../entities/subscription.entity';
import {
  type SetAsideClock,
  SINKING_FUND_FREQUENCIES,
  sinkingFundRow,
} from './subscription-insights.util';

/** Quarterly and annual charges with the monthly amount that covers the next one by its date. */
export async function sinkingFunds(
  repository: Repository<Subscription>,
  workspaceId: string,
  clockFor: (rows: Subscription[]) => Promise<SetAsideClock>,
): Promise<ReturnType<typeof sinkingFundRow>[]> {
  const subs = await repository.find({
    where: {
      workspaceId,
      status: SubscriptionStatus.ACTIVE,
      frequency: In(SINKING_FUND_FREQUENCIES),
    },
    order: { nextChargeDate: 'ASC' },
  });
  const clock = await clockFor(subs);
  return subs.map(sub => sinkingFundRow(sub, clock));
}
