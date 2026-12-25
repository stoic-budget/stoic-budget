import * as Schema from 'effect/Schema';
import * as Struct from 'effect/Struct';
import { DateOnly, DecimalString, MissingRate, Timestamp, type Wire } from '../common/wire';
import { CategoryRef } from '../reference/reference';

export const SubscriptionFrequency = Schema.Literals([
  'weekly',
  'biweekly',
  'monthly',
  'quarterly',
  'semiannual',
  'annual',
]);
export type SubscriptionFrequency = Wire<typeof SubscriptionFrequency>;

export const SubscriptionStatus = Schema.Literals(['detected', 'active', 'paused', 'cancelled']);
export type SubscriptionStatus = Wire<typeof SubscriptionStatus>;

/** One row of `GET /subscriptions`. */
export const SubscriptionItem = Schema.Struct({
  id: Schema.String,
  workspaceId: Schema.String,
  vendorName: Schema.String,
  vendorRaw: Schema.NullOr(Schema.String),
  vendorDomain: Schema.NullOr(Schema.String),
  amount: DecimalString,
  currency: Schema.String,
  frequency: SubscriptionFrequency,
  status: SubscriptionStatus,
  /** A user id; the name comes from the workspace's member list. */
  ownerId: Schema.NullOr(Schema.String),
  reviewAt: Schema.NullOr(DateOnly),
  reviewStatus: Schema.Literals(['current', 'needs_review']),
  riskStatus: Schema.Literals(['none', 'price_changed', 'date_shifted', 'missing_charge']),
  cancellationReason: Schema.NullOr(Schema.String),
  realizedAnnualSavings: DecimalString,
  /** 0..1 for a detected subscription; null for one entered by hand. */
  confidence: Schema.NullOr(DecimalString),
  nextChargeDate: Schema.NullOr(DateOnly),
  lastChargeDate: Schema.NullOr(DateOnly),
  categoryId: Schema.NullOr(Schema.String),
  category: Schema.NullOr(CategoryRef),
  /** The budget its money comes out of: its payments take that budget's category. */
  budgetId: Schema.NullOr(Schema.String),
  usageCount: Schema.Number,
  usageSince: Schema.NullOr(Timestamp),
  lastUsedAt: Schema.NullOr(Timestamp),
  sinkingGoalId: Schema.NullOr(Schema.String),
  /** Free-form detection notes; `priceChange` is the one the UI reads. */
  detectionMeta: Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown)),
  createdById: Schema.NullOr(Schema.String),
  createdAt: Timestamp,
  updatedAt: Timestamp,
  /** Monthly cost over the taps since the counter started; null until the first tap. */
  costPerUse: Schema.NullOr(Schema.Number),
  /**
   * What to put aside each month so a quarterly, half-yearly or annual charge
   * is covered by its date, as its savings goal counts it; null for the rest.
   */
  monthlySetAside: Schema.NullOr(Schema.Number),
});
export type SubscriptionItem = Wire<typeof SubscriptionItem>;

export const SubscriptionList = Schema.Array(SubscriptionItem);

/** `GET /subscriptions/upcoming?days=`: active subscriptions charging within that many days. */
export const UpcomingSubscriptionList = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    vendorName: Schema.String,
    amount: DecimalString,
    currency: Schema.String,
    nextChargeDate: Schema.NullOr(DateOnly),
  }),
);
export type UpcomingSubscriptionList = Wire<typeof UpcomingSubscriptionList>;
export type SubscriptionList = Wire<typeof SubscriptionList>;

/** A currency with no rate, and the earliest day a manual rate must cover to make it known. */

/** `GET /subscriptions/summary`, in the workspace currency. */
export const SubscriptionSummary = Schema.Struct({
  /** The three money figures are null while a currency has no rate (see `missingRates`): never a face-value sum. */
  totalMonthlyCost: Schema.NullOr(Schema.Number),
  activeCount: Schema.Number,
  upcomingCount: Schema.Number,
  /** Charges due in the next 30 days, today included; a weekly plan counts each one. */
  upcoming30DaysCount: Schema.Number,
  /** What those charges come to, in the workspace currency. */
  upcoming30DaysAmount: Schema.NullOr(Schema.Number),
  priceChangeCount: Schema.Number,
  /** What this year costs more (or less) because of the flagged price changes. */
  priceChangeYearlyEffect: Schema.NullOr(Schema.Number),
  duplicateCount: Schema.Number,
  overdueReviewCount: Schema.Number,
  /**
   * Savings of running and cancelled subscriptions, in the workspace currency;
   * null while a currency has no rate. A cancelled one's blanks only this figure.
   */
  realizedAnnualSavings: Schema.NullOr(Schema.Number),
  /** Currencies with no rate to the workspace's. Only when there are any. */
  missingRates: Schema.optionalKey(Schema.Array(Schema.String)),
  /** The same, each with the earliest day a manual rate must cover. */
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
});
export type SubscriptionSummary = Wire<typeof SubscriptionSummary>;

/** `GET /subscriptions/month-status`: this month's charges, paid so far and still to come. */
export const SubscriptionMonthStatus = Schema.Struct({
  /** Workspace currency the amounts are in. */
  currency: Schema.NullOr(Schema.String),
  /** YYYY-MM */
  month: Schema.String,
  /** The converted amounts are null while a currency has no rate (see `missingRates`). */
  paidAmount: Schema.NullOr(Schema.Number),
  paidCount: Schema.Number,
  unpaidAmount: Schema.NullOr(Schema.Number),
  unpaidCount: Schema.Number,
  /** The paid part in the payments' own currencies and the still-to-pay part in the subscriptions', unconverted. */
  paidByCurrency: Schema.Array(Schema.Struct({ currency: Schema.String, amount: Schema.Number })),
  unpaidByCurrency: Schema.Array(Schema.Struct({ currency: Schema.String, amount: Schema.Number })),
  /**
   * Currencies with no rate to the workspace's, only when there are any: the
   * amounts that add one are null, never a face-value or left-out sum.
   */
  missingRates: Schema.optionalKey(Schema.Array(Schema.String)),
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  /** Each subscription charged this month, still to pay first, then by next charge date. */
  items: Schema.Array(
    Schema.Struct({
      subscriptionId: Schema.String,
      vendorName: Schema.String,
      vendorDomain: Schema.NullOr(Schema.String),
      /** What it paid this month and the charges still to come, in the workspace currency; null with no rate. */
      amount: Schema.NullOr(Schema.Number),
      /** Every charge this month has fallen on or before today. */
      paid: Schema.Boolean,
      nextChargeDate: Schema.NullOr(DateOnly),
      /**
       * Its payments this month, in the currency each went out in: a payment
       * linked to a bank row is that row as Spent counts it, and only while it
       * counts. Absent with none.
       */
      payments: Schema.optionalKey(
        Schema.Array(Schema.Struct({ currency: Schema.String, amount: Schema.Number })),
      ),
      /**
       * The month under way only: what `amount` is made of. `price` is one
       * charge at the subscription's price today, in its currency; `settled`
       * the charges the payments settled; `withoutPayment` charge dates gone by
       * with no payment, counted as paid at the price; `toCome` charges still
       * to come at the price.
       */
      charges: Schema.optionalKey(
        Schema.Struct({
          price: Schema.Struct({ currency: Schema.String, amount: Schema.Number }),
          settled: Schema.Number,
          withoutPayment: Schema.Number,
          toCome: Schema.Number,
        }),
      ),
    }),
  ),
});
export type SubscriptionMonthStatus = Wire<typeof SubscriptionMonthStatus>;

/** `GET /subscriptions/charge-calendar`: what leaves each month, row by row. */
export const SubscriptionChargeCalendar = Schema.Struct({
  currency: Schema.NullOr(Schema.String),
  /** YYYY-MM, oldest first; `monthTotals` and each row's `amounts` follow this order. */
  months: Schema.Array(Schema.String),
  /** Null for a month with a charge in a currency that has no rate. */
  monthTotals: Schema.Array(Schema.NullOr(Schema.Number)),
  rows: Schema.Array(
    Schema.Struct({
      subscriptionId: Schema.String,
      vendorName: Schema.String,
      vendorDomain: Schema.NullOr(Schema.String),
      /** Null for a charge in a currency with no rate. */
      amounts: Schema.Array(Schema.NullOr(Schema.Number)),
      /** Subscriptions are the default; bills to pay and invoices to be paid share the grid. */
      kind: Schema.optional(Schema.Literals(['subscription', 'payable', 'invoice'])),
    }),
  ),
  /** Currencies with no rate to the workspace's: their charges are null. Only when there are any (#787). */
  missingRates: Schema.optionalKey(Schema.Array(Schema.String)),
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
});
export type SubscriptionChargeCalendar = Wire<typeof SubscriptionChargeCalendar>;

/** `GET /subscriptions/duplicates`: rows that look like the same service paid twice. */
export const SubscriptionDuplicateGroups = Schema.Array(
  Schema.Struct({
    key: Schema.String,
    items: Schema.Array(
      Schema.Struct({
        id: Schema.String,
        vendorName: Schema.String,
        amount: Schema.Number,
        currency: Schema.String,
        frequency: SubscriptionFrequency,
        status: SubscriptionStatus,
        ownerId: Schema.NullOr(Schema.String),
      }),
    ),
  }),
);
export type SubscriptionDuplicateGroups = Wire<typeof SubscriptionDuplicateGroups>;

/** One payment of a subscription; `transactionId` is null until it is linked to a bank row. */
export const SubscriptionChargeRow = Schema.Struct({
  id: Schema.String,
  transactionId: Schema.NullOr(Schema.String),
  amount: DecimalString,
  currency: Schema.String,
  chargeDate: DateOnly,
  expectedAmount: DecimalString,
  expectedDate: Schema.NullOr(DateOnly),
  matchStatus: Schema.Literals(['matched', 'price_changed', 'date_shifted']),
  createdAt: Timestamp,
});
export type SubscriptionChargeRow = Wire<typeof SubscriptionChargeRow>;

/**
 * `GET /subscriptions/charge-candidates?vendorName=&statementId=`: expense rows
 * not yet a payment of any subscription, the vendor's own first, then newest.
 */
export const SubscriptionChargeCandidates = Schema.Array(
  Schema.Struct({
    transactionId: Schema.String,
    /** The bank's name for the payee; redacted for a private row the viewer cannot read. */
    counterpartyName: Schema.String,
    transactionDate: DateOnly,
    amount: Schema.Number,
    currency: Schema.String,
    /** The row's payee looks like this vendor. */
    matchesVendor: Schema.Boolean,
  }),
);
export type SubscriptionChargeCandidates = Wire<typeof SubscriptionChargeCandidates>;

/** `GET /subscriptions/:id`: the subscription with its charges and decisions. */
export const SubscriptionDetail = Schema.Struct({
  subscription: SubscriptionItem.mapFields(
    Struct.omit(['category', 'costPerUse', 'monthlySetAside']),
  ),
  charges: Schema.Array(SubscriptionChargeRow),
  /**
   * Payees whose new rows become payments of this subscription on their own:
   * those of the rows a person linked to it. `shared` when another active
   * subscription has the same payee, so neither gets its rows automatically.
   */
  autoLinkPayees: Schema.Array(
    Schema.Struct({ payeeId: Schema.String, name: Schema.String, shared: Schema.Boolean }),
  ),
  decisions: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      actorId: Schema.NullOr(Schema.String),
      decision: Schema.Literals(['owner_assigned', 'keep', 'review', 'cancelled', 'price_reduced']),
      ownerId: Schema.NullOr(Schema.String),
      note: Schema.NullOr(Schema.String),
      savingsAmount: Schema.NullOr(DecimalString),
      createdAt: Timestamp,
    }),
  ),
});
export type SubscriptionDetail = Wire<typeof SubscriptionDetail>;

/**
 * The answer of a write to one subscription (create, update, owner, decision,
 * confirm): the row as `GET /subscriptions` has it, without the usage and
 * set-aside figures.
 */
export const SubscriptionRecord = SubscriptionItem.mapFields(
  Struct.omit(['costPerUse', 'monthlySetAside']),
);
export type SubscriptionRecord = Wire<typeof SubscriptionRecord>;

/** `GET /subscriptions/sinking-funds`: big charges and the monthly set-aside that covers them. */
export const SinkingFundList = Schema.Array(
  Schema.Struct({
    subscriptionId: Schema.String,
    vendorName: Schema.String,
    amount: Schema.Number,
    currency: Schema.String,
    frequency: SubscriptionFrequency,
    nextChargeDate: Schema.NullOr(DateOnly),
    /** Null while the charge has no date. */
    monthlySetAside: Schema.NullOr(Schema.Number),
    goalId: Schema.NullOr(Schema.String),
  }),
);
export type SinkingFundList = Wire<typeof SinkingFundList>;

/** `POST /subscriptions/:id/sinking-fund`: the savings goal, created now or before. */
export const SinkingFundResult = Schema.Struct({
  goalId: Schema.String,
  monthlySetAside: Schema.NullOr(Schema.Number),
  created: Schema.Boolean,
});
export type SinkingFundResult = Wire<typeof SinkingFundResult>;

/** `POST /subscriptions/:id/merge`. */
export const SubscriptionMergeResult = Schema.Struct({
  /**
   * Payments for the person to check: rows that could be a payment already
   * there (left out, to be linked from the card) and payments typed in that
   * could be one too (kept, since nothing else remembers them).
   */
  toCheck: Schema.Number,
});
export type SubscriptionMergeResult = Wire<typeof SubscriptionMergeResult>;
