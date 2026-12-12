import * as Schema from 'effect/Schema';
import { DateOnly, DecimalString, MissingRate, Timestamp, type Wire } from '../common/wire';

export const TaxRateKind = Schema.Literals(['standard', 'reduced', 'zero', 'exempt']);
export type TaxRateKind = Wire<typeof TaxRateKind>;

/** One row of `GET /tax-rates`: the workspace's own rates. */
export const TaxRateItem = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  /** Percent, as a decimal string. */
  rate: DecimalString,
  isDefault: Schema.Boolean,
  isEnabled: Schema.Boolean,
  jurisdictionId: Schema.NullOr(Schema.String),
  code: Schema.NullOr(Schema.String),
  kind: TaxRateKind,
  validFrom: DateOnly,
  validTo: Schema.NullOr(DateOnly),
  isInclusive: Schema.Boolean,
  isReverseCharge: Schema.Boolean,
});
export type TaxRateItem = Wire<typeof TaxRateItem>;

export const TaxRateList = Schema.Array(TaxRateItem);
export type TaxRateList = Wire<typeof TaxRateList>;

/** A country's consumption-tax regime, from the reference data. */
export const TaxJurisdictionItem = Schema.Struct({
  id: Schema.String,
  code: Schema.String,
  name: Schema.String,
  taxName: Schema.String,
  currency: Schema.String,
  scheme: Schema.Literals(['vat', 'gst', 'sales_tax', 'none']),
  isEu: Schema.Boolean,
  filingPeriod: Schema.Literals(['monthly', 'quarterly', 'annual']),
  registrationThreshold: Schema.NullOr(DecimalString),
  thresholdPeriod: Schema.NullOr(Schema.Literals(['calendar_year', 'rolling_12m'])),
});
export type TaxJurisdictionItem = Wire<typeof TaxJurisdictionItem>;

/** `GET /tax/jurisdictions`. */
export const TaxJurisdictionList = Schema.Array(TaxJurisdictionItem);
export type TaxJurisdictionList = Wire<typeof TaxJurisdictionList>;

/** `GET /tax/jurisdictions/:code/rates`. */
export const JurisdictionRateList = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    code: Schema.String,
    name: Schema.String,
    rate: DecimalString,
    kind: TaxRateKind,
    isDefault: Schema.Boolean,
    validFrom: DateOnly,
    validTo: Schema.NullOr(DateOnly),
  }),
);
export type JurisdictionRateList = Wire<typeof JurisdictionRateList>;

/** `GET /tax/settings`. */
export const WorkspaceTaxSettings = Schema.Struct({
  jurisdiction: Schema.NullOr(TaxJurisdictionItem),
  vatStatus: Schema.Literals(['registered', 'small_business', 'not_registered']),
});
export type WorkspaceTaxSettings = Wire<typeof WorkspaceTaxSettings>;

/**
 * `GET /tax/settings/threshold`: null without a jurisdiction, and for a
 * workspace that is VAT-registered already or a household (sent as an empty body).
 */
export const TaxThresholdStatus = Schema.NullOr(
  Schema.Struct({
    threshold: Schema.NullOr(Schema.Number),
    /** Null while a counted sale has no exchange rate: the figure would be partial. */
    turnover: Schema.NullOr(Schema.Number),
    currency: Schema.String,
    percentUsed: Schema.NullOr(Schema.Number),
    periodStart: Schema.String,
    periodEnd: Schema.String,
    window: Schema.String,
    /** Currencies of sales left out for want of an exchange rate on their day. */
    missingRateCurrencies: Schema.Array(Schema.String),
    /** Each with the first day a rate is missing for. */
    missing: Schema.Array(MissingRate),
  }),
);
export type TaxThresholdStatus = Wire<typeof TaxThresholdStatus>;

/** One row of `GET /tax/rules`: which rate a category's rows get. */
export const TaxRuleItem = Schema.Struct({
  id: Schema.String,
  categoryId: Schema.NullOr(Schema.String),
  taxRateCode: Schema.String,
  priority: Schema.Number,
  direction: Schema.Literals(['expense', 'income', 'both']),
  isEnabled: Schema.Boolean,
});
export type TaxRuleItem = Wire<typeof TaxRuleItem>;

export const TaxRuleList = Schema.Array(TaxRuleItem);
export type TaxRuleList = Wire<typeof TaxRuleList>;

export const TaxReturnLine = Schema.Struct({
  transactionId: Schema.String,
  date: Schema.String,
  counterparty: Schema.String,
  direction: Schema.Literals(['output', 'input', 'reverse_charge']),
  currency: Schema.String,
  taxAmount: Schema.Number,
  netAmount: Schema.Number,
  /** The line's VAT rate when known: a row paying invoices at several rates is a line per rate. */
  ratePercent: Schema.optional(Schema.NullOr(Schema.Number)),
  exchangeRate: Schema.Number,
  taxAmountConverted: Schema.Number,
});
export type TaxReturnLine = Wire<typeof TaxReturnLine>;

/** `GET /tax/returns/preview`: the period computed live. */
export const TaxReturnPreview = Schema.Struct({
  /** The three totals are null while `missingRates` is not empty. */
  outputTax: Schema.NullOr(Schema.Number),
  inputTax: Schema.NullOr(Schema.Number),
  netPayable: Schema.NullOr(Schema.Number),
  currency: Schema.String,
  lines: Schema.Array(TaxReturnLine),
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  /**
   * Rows left out because no exchange rate exists for their day. A return
   * with any of these is incomplete and cannot be filed.
   */
  missingRates: Schema.Array(
    Schema.Struct({
      transactionId: Schema.String,
      date: Schema.String,
      currency: Schema.String,
      /** The currency the rate has to lead into; absent when that is the workspace currency. */
      to: Schema.optionalKey(Schema.String),
      counterparty: Schema.String,
    }),
  ),
  /** Rows of the period with tax still waiting in Review: not in the return until approved. */
  awaitingReview: Schema.Number,
  /** Counted rows of the period with no category: no tax is worked out for them. */
  uncategorized: Schema.Number,
  /**
   * Rows paying invoices in another currency that still carry the category's
   * VAT, not the invoices': no exchange rate for their day yet.
   */
  invoiceVatPending: Schema.Number,
});
export type TaxReturnPreview = Wire<typeof TaxReturnPreview>;

/** `GET /tax/returns/period`: the saved return of a period, frozen once filed. */
export const TaxReturnRecord = Schema.Struct({
  id: Schema.String,
  jurisdictionId: Schema.String,
  periodStart: DateOnly,
  periodEnd: DateOnly,
  status: Schema.Literals(['draft', 'filed']),
  outputTax: Schema.NullOr(DecimalString),
  inputTax: Schema.NullOr(DecimalString),
  netPayable: Schema.NullOr(DecimalString),
  currency: Schema.String,
  filedAt: Schema.NullOr(Timestamp),
  snapshot: Schema.NullOr(Schema.Array(TaxReturnLine)),
  createdAt: Timestamp,
  /**
   * Filed returns read by period only: rows the period's return counts today
   * but the filed one does not hold: confirmed, moved in or taxed after
   * filing, or without an exchange rate; in neither this return nor the next (#669).
   */
  notInFiledReturn: Schema.optional(
    Schema.Array(
      Schema.Struct({
        transactionId: Schema.String,
        /** Confirmed late, moved in or taxed late, or no exchange rate for its day. */
        reason: Schema.Literals(['confirmed_late', 'changed_late', 'no_rate']),
        date: DateOnly,
        counterparty: Schema.String,
        /** What the return reports: the notional figure under reverse charge. Null while waiting. */
        taxAmount: Schema.NullOr(Schema.Number),
        currency: Schema.String,
        to: Schema.optionalKey(Schema.String),
        /** When the row was confirmed; null when that is not known. */
        confirmedAt: Schema.NullOr(Timestamp),
      }),
    ),
  ),
});
export type TaxReturnRecord = Wire<typeof TaxReturnRecord>;

/** `GET /tax/returns`: every saved return of the workspace. */
export const TaxReturnRecordList = Schema.Array(TaxReturnRecord);
export type TaxReturnRecordList = Wire<typeof TaxReturnRecordList>;

/** `PUT /tax/settings/jurisdiction`: the country taken over, and how many rates moved. */
export const JurisdictionAdoption = Schema.Struct({
  jurisdictionCode: Schema.String,
  adopted: Schema.Number,
  retired: Schema.Number,
  effectiveFrom: DateOnly,
});
export type JurisdictionAdoption = Wire<typeof JurisdictionAdoption>;
