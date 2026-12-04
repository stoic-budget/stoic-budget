import { amountScaleOf } from '../../contracts/common/currency-minor-units';
import type {
  SubscriptionFrequency,
  SubscriptionRiskStatus,
} from '../../entities/subscription.entity';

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
    monthlyCost: number;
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
    monthlyCost: number;
    count: number;
  }>;
  totalMonthlyCost: number;
  /** Currencies with no rate to `currency`: their rows count at face value (#787). */
  missingRates?: string[];
}

/**
 * The CSV's monthly cost: a number in the report currency, or, for a currency
 * without a rate, the face value with its own code, so a spreadsheet neither
 * reads it as the report currency nor adds it into a SUM (#787).
 */
export function monthlyCostCell(
  row: BusinessSubscriptionsReport['rows'][number],
  missingRates: readonly string[] | undefined,
  quote: (value: string) => string,
): string {
  const code = row.subscriptionCurrency.toUpperCase();
  const amount = row.monthlyCost.toFixed(2);
  return missingRates?.includes(code) ? quote(`${amount} ${code}`) : amount;
}
