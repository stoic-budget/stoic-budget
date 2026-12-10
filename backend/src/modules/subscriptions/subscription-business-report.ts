import { storedDecimal } from '../../common/utils/money.util';
import { amountScaleOf } from '../../contracts/common/currency-minor-units';
import type {
  SubscriptionFrequency,
  SubscriptionRiskStatus,
} from '../../entities/subscription.entity';
import { monthlyCost } from './subscription-insights.util';

/** A stored amount as printed in its own currency: three digits for a three-decimal one. */
export const inOwnDigits = (amount: number | string, currency: string): string =>
  Number(amount).toFixed(amountScaleOf(currency));

export interface BusinessSubscriptionsReport {
  currency: string;
  rows: Array<{
    id: string;
    vendorName: string;
    owner: string | null;
    ownerId: string | null;
    /** Null for a subscription in a currency with no rate. */
    monthlyCost: number | null;
    frequency: SubscriptionFrequency;
    amount: number;
    subscriptionCurrency: string;
    nextChargeDate: Date | null;
    reviewAt: Date | null;
    riskStatus: SubscriptionRiskStatus;
  }>;
  byOwner: Array<{
    owner: string | null;
    ownerId: string | null;
    /** Null when one of the owner's subscriptions has no rate. */
    monthlyCost: number | null;
    count: number;
  }>;
  /** Null while a currency has no rate. */
  totalMonthlyCost: number | null;
  /** Currencies with no rate to `currency`: their rows have no monthly cost (#787). */
  missingRates?: string[];
}

/**
The CSV's monthly cost: a number in the report currency, or, for a currency
 * without a rate, the face value with its own code, so a spreadsheet neither
 * reads it as the report currency nor adds it into a SUM (#787).
 */
export function monthlyCostCell(
  row: BusinessSubscriptionsReport['rows'][number],
  missingRates: readonly string[] | undefined,
  quote: (value: string) => string,
): string {
  const code = row.subscriptionCurrency.toUpperCase();
  if (row.monthlyCost === null) {
    const face = monthlyCost(row.amount, row.frequency).toFixed(amountScaleOf(code));
    return quote(`${face} ${code}`);
  }
  // The service rounds it to two decimals; the cell prints exactly that, no invented digits.
  const amount = storedDecimal(row.monthlyCost, null);
  return missingRates?.includes(code) ? quote(`${amount} ${code}`) : amount;
}
