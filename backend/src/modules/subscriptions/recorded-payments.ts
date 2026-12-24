import type { Repository } from 'typeorm';
import { flowAmountSql, flowsSql } from '../../common/utils/counted-transactions.util';
import { roundToScale } from '../../common/utils/money.util';
import type { SubscriptionMonthStatus } from '../../contracts';
import type { SubscriptionFrequency } from '../../entities/subscription.entity';
import type { SubscriptionCharge } from '../../entities/subscription-charge.entity';
import { type DateRange, dayKey } from '../pay-period/pay-period-dates';
import { paidAhead, settledDateOf } from './charge-calendar.util';
import { CurrencyTotals } from './currency-totals';
import type { WorkspaceMoney } from './month-status-history';

type Item = SubscriptionMonthStatus['items'][number];

/** One subscription's payments of the month, the charges they settled and its price today. */
export interface SubscriptionPayments {
  payments: CurrencyTotals;
  /** The day of each charge the payments settled: two payments of one charge settle it once. */
  settled: Set<string>;
  price: { amount: number; currency: string };
}

/** A month's recorded payments, per subscription and together. */
export interface RecordedPayments {
  /** One row per subscription that has a payment in the month. */
  items: Map<string, Item>;
  /** How many payments each subscription has in the month. */
  counts: Map<string, number>;
  own: Map<string, SubscriptionPayments>;
  /**
   * The days of the charges each subscription has a payment for, whichever month
   * it was paid in: the 1 December charge paid on 29 November is not owed or
   * counted again in December. Days of other months can be among them.
   */
  covered: Map<string, Set<string>>;
  /** In the workspace currency, each payment at its own day's rate. */
  paidAmount: number;
  paidByCurrency: CurrencyTotals;
}

type PaymentRow = {
  id: string;
  subscriptionId: string;
  expectedDate: string | null;
  /** The bank row's day was changed after the payment was booked. */
  moved: boolean;
  nextChargeDate: string | null;
  frequency: SubscriptionFrequency;
  billingDay: number | null;
  vendorName: string;
  vendorDomain: string | null;
  price: string;
  priceCurrency: string;
  amount: string;
  currency: string;
  day: string;
};

/**
 * A payment linked to a bank row is that row as Spent and Reports count it:
 * its amount, currency and day as they are now, and only while it counts as
 * spending (`flowsSql`: confirmed, no suspected duplicate, its statement not in
 * the trash, not left out of budgets; not a transfer). A row that became
 * income is money back, not a payment. A payment typed in by hand has no row
 * and counts as recorded.
 *
 * Besides the month's payments ($2 to $3) it reads those of other months that
 * may have settled one of its charges: booked against it, or to be placed by
 * their day (`settledDay`).
 */
const PAYMENTS_SQL = `
  SELECT c.id,
         c.subscription_id AS "subscriptionId",
         c.expected_date::text AS "expectedDate",
         COALESCE(t.transaction_date, c.charge_date) <> c.charge_date AS moved,
         s.next_charge_date::text AS "nextChargeDate",
         s.frequency,
         s.billing_day AS "billingDay",
         s.vendor_name AS "vendorName",
         s.vendor_domain AS "vendorDomain",
         s.amount AS price,
         s.currency AS "priceCurrency",
         CASE WHEN t.id IS NULL THEN c.amount ELSE ${flowAmountSql('t')} END AS amount,
         COALESCE(t.currency, c.currency) AS currency,
         COALESCE(t.transaction_date, c.charge_date)::text AS day
    FROM subscription_charges c
    JOIN subscriptions s ON s.id = c.subscription_id AND s.workspace_id = c.workspace_id
    LEFT JOIN transactions t ON t.id = c.transaction_id AND t.workspace_id = c.workspace_id
   WHERE c.workspace_id = $1
     AND (c.transaction_id IS NULL
          OR (t.id IS NOT NULL AND t.transfer_pair_id IS NULL AND t.transaction_type = 'expense' AND ${flowsSql('t')}))
     AND (COALESCE(t.transaction_date, c.charge_date) BETWEEN $2 AND $3
          OR c.expected_date BETWEEN $2 AND $3
          OR c.expected_date IS NULL
          OR t.transaction_date <> c.charge_date)
   ORDER BY day ASC, c.id ASC`;

/**
 * The charge a payment settled: the one it was booked against, or the
 * schedule's nearest to its day when none was kept, the row's day was changed
 * since (nothing books the payment again then), or a late payment was booked
 * against the charge after its own (`paidAhead`, #608).
 */
function settledDay(row: PaymentRow, day: string): string {
  const { expectedDate, frequency } = row;
  const booked =
    expectedDate &&
    !row.moved &&
    (expectedDate <= day || paidAhead({ chargeDate: day, expectedDate }, frequency));
  return booked ? expectedDate : String(settledDateOf(row, day));
}

/**
 * The payments recorded in a month, each at what it went out at, in its own
 * currency, converted at its own day's rate; per subscription and together. A
 * payment of another month only adds the charge it settled to `covered`.
 */
export async function recordedPayments(
  charges: Repository<SubscriptionCharge>,
  { currency, convert, isMissing }: WorkspaceMoney,
  workspaceId: string,
  month: DateRange,
): Promise<RecordedPayments> {
  const [first, last] = [dayKey(month.start), dayKey(month.end)];
  const rows: PaymentRow[] = await charges.query(PAYMENTS_SQL, [workspaceId, first, last]);

  const recorded: RecordedPayments = {
    items: new Map(),
    counts: new Map(),
    own: new Map(),
    covered: new Map(),
    paidAmount: 0,
    paidByCurrency: new CurrencyTotals(),
  };
  for (const row of rows) {
    const dayText = String(row.day).slice(0, 10);
    const id = row.subscriptionId;
    const settled = settledDay(row, dayText);
    recorded.covered.set(id, (recorded.covered.get(id) ?? new Set<string>()).add(settled));
    if (dayText < first || dayText > last) continue;

    const amount = Number(row.amount);
    recorded.paidByCurrency.add(row.currency, amount);
    const converted =
      currency && row.currency.toUpperCase() !== currency
        ? await convert(amount, row.currency, new Date(`${dayText}T00:00:00`))
        : amount;
    recorded.paidAmount += converted;
    recorded.counts.set(id, (recorded.counts.get(id) ?? 0) + 1);
    const own = recorded.own.get(id) ?? {
      payments: new CurrencyTotals(),
      settled: new Set<string>(),
      price: { amount: Number(row.price), currency: row.priceCurrency.toUpperCase() },
    };
    own.payments.add(row.currency, amount);
    own.settled.add(settled);
    recorded.own.set(id, own);
    const item = recorded.items.get(id);
    recorded.items.set(id, {
      subscriptionId: id,
      vendorName: row.vendorName,
      vendorDomain: row.vendorDomain ?? null,
      amount:
        isMissing(row.currency) || item?.amount === null
          ? null
          : roundToScale((item?.amount ?? 0) + converted),
      paid: true,
      nextChargeDate: dayText,
      payments: own.payments.list(),
    });
  }
  return recorded;
}
