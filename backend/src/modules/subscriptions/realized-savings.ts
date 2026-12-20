import { In, type Repository } from 'typeorm';
import { roundToScale } from '../../common/utils/money.util';
import { type Subscription, SubscriptionStatus } from '../../entities/subscription.entity';
import { annualCost } from './subscription-insights.util';
import type { summaryConverter } from './summary-currency';

/** What a cancellation saves when the person names no figure: a year of the price. */
const yearOfPrice = (subscription: Subscription): number =>
  roundToScale(annualCost(Number(subscription.amount), subscription.frequency));

/** Cancelled, for the reason given, saving the figure named or a year of the price. */
export function recordCancellation(
  subscription: Subscription,
  dto: { note?: string | null; realizedAnnualSavings?: number | null },
): void {
  subscription.status = SubscriptionStatus.CANCELLED;
  subscription.cancellationReason = dto.note ?? null;
  subscription.realizedAnnualSavings = dto.realizedAnnualSavings ?? yearOfPrice(subscription);
}

/**
 * A status change. Moving into cancelled saves a year of the price, as
 * "Record cancellation" does; bringing a cancelled one back undoes it.
 */
export function moveStatus(subscription: Subscription, status: SubscriptionStatus): void {
  const was = subscription.status;
  if (status === was) return;
  if (status === SubscriptionStatus.CANCELLED) {
    subscription.realizedAnnualSavings = yearOfPrice(subscription);
  } else if (was === SubscriptionStatus.CANCELLED) {
    subscription.realizedAnnualSavings = 0;
  }
  subscription.status = status;
}

type Converter = ReturnType<typeof summaryConverter>;
type Gaps = ReturnType<Converter['missingRates']>;

/** Both answers' missing currencies, each with the earlier first day. */
function mergeGaps(a: Gaps, b: Gaps): Gaps {
  const days = new Map<string, string>();
  for (const { currency, firstDay } of [...(a.missing ?? []), ...(b.missing ?? [])]) {
    const known = days.get(currency);
    if (known === undefined || firstDay < known) days.set(currency, firstDay);
  }
  if (days.size === 0) return {};
  const codes = [...days.keys()].sort();
  return {
    missingRates: codes,
    missing: codes.map(currency => ({ currency, firstDay: days.get(currency) as string })),
  };
}

/**
 * Every recorded saving, in the workspace currency: a price cut on a running
 * subscription and a cancelled one alike. Cancelled rows convert apart, so a
 * currency with no rate among them blanks this figure alone, not the
 * summary's figures about what is still paid.
 */
export async function realizedSavings(
  repository: Repository<Subscription>,
  workspaceId: string,
  running: Converter,
  cancelledOnly: Converter,
): Promise<{ realizedAnnualSavings: number | null } & Gaps> {
  const rows = await repository.find({
    where: {
      workspaceId,
      status: In([SubscriptionStatus.ACTIVE, SubscriptionStatus.CANCELLED]),
    },
  });
  const amounts = await Promise.all(
    rows.map(sub =>
      (sub.status === SubscriptionStatus.CANCELLED ? cancelledOnly : running).convert(
        Number(sub.realizedAnnualSavings ?? 0),
        sub.currency,
      ),
    ),
  );
  const total = roundToScale(amounts.reduce((sum, value) => sum + value, 0));
  return {
    realizedAnnualSavings: cancelledOnly.known(running.known(total)),
    ...mergeGaps(running.missingRates(), cancelledOnly.missingRates()),
  };
}
