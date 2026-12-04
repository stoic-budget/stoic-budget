import type { SubscriptionChargeRow } from '../../contracts';
import type { SubscriptionCharge } from '../../entities/subscription-charge.entity';
import { inOwnDigits } from './subscription-business-report';

/** A `date` column comes back from Postgres as a string but is assigned as a Date; both read as a day here. */
export function toDay(value: Date | string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
}

/** A charge as `SubscriptionChargeRow`: decimals as strings, days as YYYY-MM-DD. */
export function toChargeRow(charge: SubscriptionCharge): SubscriptionChargeRow {
  return {
    id: charge.id,
    transactionId: charge.transactionId ?? null,
    amount: inOwnDigits(charge.amount, charge.currency),
    currency: charge.currency,
    chargeDate: toDay(charge.chargeDate) ?? '',
    expectedAmount: inOwnDigits(charge.expectedAmount, charge.currency),
    expectedDate: toDay(charge.expectedDate),
    matchStatus: charge.matchStatus,
    createdAt: new Date(charge.createdAt).toISOString(),
  };
}
