import { roundToScale } from '../../../common/utils/money.util';
import { SubscriptionFrequency } from '../../../entities/subscription.entity';
import { convertStrict, UnratedRowsError } from '../analyzers/unrated-rows';

const MONTHLY_FACTOR: Record<SubscriptionFrequency, number> = {
  [SubscriptionFrequency.WEEKLY]: 52 / 12,
  [SubscriptionFrequency.BIWEEKLY]: 26 / 12,
  [SubscriptionFrequency.MONTHLY]: 1,
  [SubscriptionFrequency.QUARTERLY]: 1 / 3,
  [SubscriptionFrequency.SEMIANNUAL]: 1 / 6,
  [SubscriptionFrequency.ANNUAL]: 1 / 12,
};

/** What the subscriptions cost a month, or null while one of them is in a currency with no rate. */
export function monthlyTotalOf(
  subscriptions: Array<{
    amount: string | number;
    currency: string;
    frequency: SubscriptionFrequency;
  }>,
  rates: Map<string, number>,
): number | null {
  try {
    return roundToScale(
      subscriptions.reduce(
        (sum, item) =>
          sum + convertStrict(rates, item.amount, item.currency) * MONTHLY_FACTOR[item.frequency],
        0,
      ),
    );
  } catch (error) {
    if (error instanceof UnratedRowsError) return null;
    throw error;
  }
}
