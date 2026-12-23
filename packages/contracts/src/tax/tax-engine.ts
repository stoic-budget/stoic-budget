import * as Schema from 'effect/Schema';
import { MissingRate, type Wire } from '../common/wire';

const FilingFrequency = Schema.Literals(['monthly', 'quarterly', 'annual']);
const VatStatusLiteral = Schema.Literals(['registered', 'small_business', 'not_registered']);
const TransactionKind = Schema.Literals(['income', 'expense']);

/** `GET|PUT /tax/settings/vat-filing`: how often the workspace files VAT returns. */
export const VatFilingSettings = Schema.Struct({
  /** Null: the jurisdiction's usual frequency applies. */
  frequency: Schema.NullOr(FilingFrequency),
  isDefault: Schema.Boolean,
  /** The workspace holds a standing filing extension (Dauerfristverlängerung), as it said. */
  extension: Schema.Boolean,
});
export type VatFilingSettings = Wire<typeof VatFilingSettings>;

/** `GET|PUT /tax/settings/reserve`: the workspace's own rule for money held for tax. */
export const TaxReserveSettings = Schema.Struct({
  percent: Schema.NullOr(Schema.Number),
  paymentsCategoryId: Schema.NullOr(Schema.String),
});
export type TaxReserveSettings = Wire<typeof TaxReserveSettings>;

/** `GET /tax/settings/reserve/amount`: how much of the money held is owed as tax. */
export const TaxReserve = Schema.Struct({
  currency: Schema.String,
  year: Schema.Number,
  asOf: Schema.String,
  // Every figure below is null while a row has no exchange rate on its day: never the rest added up.
  vat: Schema.NullOr(
    Schema.Struct({
      net: Schema.NullOr(Schema.Number),
      outputTax: Schema.NullOr(Schema.Number),
      inputTax: Schema.NullOr(Schema.Number),
    }),
  ),
  incomeTax: Schema.NullOr(
    Schema.Struct({
      percent: Schema.Number,
      earnings: Schema.NullOr(Schema.Number),
      amount: Schema.NullOr(Schema.Number),
    }),
  ),
  /** Last year's tax still unpaid at its end: owed this year too, so its payment settles it first. */
  carriedOver: Schema.NullOr(Schema.Number),
  payments: Schema.Struct({
    categoryId: Schema.NullOr(Schema.String),
    amount: Schema.NullOr(Schema.Number),
    count: Schema.Number,
  }),
  total: Schema.NullOr(Schema.Number),
  /** Currencies of rows with no exchange rate on their day: the figures above are unknown while any. */
  missingRateCurrencies: Schema.Array(Schema.String),
  /** Each with the first day a rate is missing for. */
  missing: Schema.Array(MissingRate),
});
export type TaxReserve = Wire<typeof TaxReserve>;

/** `PUT /tax/settings/vat-status`: the status, and how many rows were taxed again. */
export const VatStatusChange = Schema.Struct({
  vatStatus: VatStatusLiteral,
  reassessed: Schema.Number,
});
export type VatStatusChange = Wire<typeof VatStatusChange>;

/** `POST /tax/settings/reassess`. */
export const TaxReassessment = Schema.Struct({ reassessed: Schema.Number });
export type TaxReassessment = Wire<typeof TaxReassessment>;

const OfficialRateDifference = Schema.Struct({
  key: Schema.String,
  kind: Schema.Literals(['standard_changed', 'reduced_missing', 'reduced_unlisted']),
  official: Schema.NullOr(Schema.Number),
  ours: Schema.NullOr(Schema.Number),
  /** When the official rate applies from, when the source says. */
  from: Schema.NullOr(Schema.String),
  categories: Schema.Array(Schema.String),
  canApply: Schema.Boolean,
});

/**
 * `GET /tax/settings/official-rates`, and the answer of refreshing, applying
 * and dismissing: the workspace's rates against the member state's (TEDB).
 */
export const OfficialRatesCheck = Schema.Struct({
  supported: Schema.Boolean,
  country: Schema.NullOr(Schema.String),
  fetchedAt: Schema.NullOr(Schema.String),
  sourceUrl: Schema.String,
  differences: Schema.Array(OfficialRateDifference),
  dismissed: Schema.Array(OfficialRateDifference),
});
export type OfficialRatesCheck = Wire<typeof OfficialRatesCheck>;

/** One row of `GET /tax/deadlines` (and of `PUT /tax/deadlines/filed-elsewhere`). */
export const TaxDeadline = Schema.Struct({
  kind: Schema.Literals(['vat_return', 'income_tax']),
  periodStart: Schema.String,
  periodEnd: Schema.String,
  dueDate: Schema.String,
  daysLeft: Schema.Number,
  done: Schema.Boolean,
  filedElsewhere: Schema.Boolean,
  returnName: Schema.String,
  /** Where the due date comes from: the law itself, or a published calendar. */
  basis: Schema.Literals(['statute', 'published']),
  checkedAt: Schema.String,
});
export type TaxDeadline = Wire<typeof TaxDeadline>;

export const TaxDeadlineList = Schema.Array(TaxDeadline);
export type TaxDeadlineList = Wire<typeof TaxDeadlineList>;

/** `GET /tax/year-report`: the year's tax-relevant rows by category. */
export const TaxYearReport = Schema.Struct({
  year: Schema.Number,
  currency: Schema.String,
  categories: Schema.Array(
    Schema.Struct({
      categoryId: Schema.NullOr(Schema.String),
      name: Schema.String,
      type: TransactionKind,
      count: Schema.Number,
      /** Null while one of its rows has no rate. */
      total: Schema.NullOr(Schema.Number),
      documentCount: Schema.Number,
    }),
  ),
  rows: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      date: Schema.String,
      counterparty: Schema.String,
      categoryId: Schema.NullOr(Schema.String),
      categoryName: Schema.NullOr(Schema.String),
      type: TransactionKind,
      amount: Schema.Number,
      currency: Schema.String,
      converted: Schema.NullOr(Schema.Number),
      documentCount: Schema.Number,
      /** Marked tax-relevant on the row itself rather than through its category. */
      markedOnRow: Schema.Boolean,
    }),
  ),
  total: Schema.Struct({
    income: Schema.NullOr(Schema.Number),
    expense: Schema.NullOr(Schema.Number),
  }),
  missingRateCurrencies: Schema.Array(Schema.String),
  /** Each with the first day a rate is missing for. */
  missing: Schema.Array(MissingRate),
});
export type TaxYearReport = Wire<typeof TaxYearReport>;
