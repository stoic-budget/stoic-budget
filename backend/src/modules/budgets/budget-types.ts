import type { MissingRate } from '../../contracts/money/rated';
import type { Budget } from '../../entities/budget.entity';
import type { PeriodPosition } from './budget-period-position.util';

export interface BudgetWithSpending extends Budget, PeriodPosition {
  /** Null while a row in the period has no rate: see `missing`. Never the smaller sum. */
  spentAmount: number | null;
  percentUsed: number | null;
  /** What the period has to spend once rollover is settled; equals the limit without rollover. Null when a settled period had an unrated row. */
  availableAmount: number | null;
  /** availableAmount minus the limit: positive = leftover carried in, negative = overspend carried in. */
  carriedAmount: number | null;
  /** Currencies with no rate, each with the earliest day a manual rate must cover. */
  missing: MissingRate[];
  /** Spending in currencies with no rate to the budget's, left out of spentAmount. */
  unconvertedSpending: UnconvertedSpending[];
  /**
   * The category's spending earlier in the current period than the budget's
   * start date, per currency as booked: not counted, and said so on the card.
   */
  beforeStartSpending: UnconvertedSpending[];
  /** Charges of active subscriptions paid from it still to come this period, in its currency. */
  subscriptionReserve: SubscriptionReserve;
}

export interface SubscriptionReserve {
  /** Null while one of the charges has no rate to the budget's currency (see `missing`). */
  amount: number | null;
  items: Array<{ subscriptionId: string; vendorName: string; amount: number | null }>;
}

/** Spending left out of a budget's figure: no rate from its currency to the budget's. */
export interface UnconvertedSpending {
  currency: string;
  amount: number;
}
