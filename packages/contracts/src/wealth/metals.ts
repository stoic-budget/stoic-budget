import * as Schema from 'effect/Schema';
import { DateOnly, MissingRate, Timestamp, type Wire } from '../common/wire';
import { InvestmentPriceSource } from './investments';

/** The four metals with an ISO 4217 code, so the rate tables already quote them. */
export const Metal = Schema.Literals(['XAU', 'XAG', 'XPT', 'XPD']);
export type Metal = Wire<typeof Metal>;

export const MetalWeightUnit = Schema.Literals(['g', 'ozt', 'kg']);
export type MetalWeightUnit = Wire<typeof MetalWeightUnit>;

/** A purchase receipt, enough of it to recognise; also a row of `GET /metals/receipt-options`. */
export const MetalReceipt = Schema.Struct({
  id: Schema.String,
  vendor: Schema.NullOr(Schema.String),
  date: Schema.NullOr(DateOnly),
  amount: Schema.NullOr(Schema.Number),
  currency: Schema.NullOr(Schema.String),
});
export type MetalReceipt = Wire<typeof MetalReceipt>;

export const MetalReceiptList = Schema.Array(MetalReceipt);
export type MetalReceiptList = Wire<typeof MetalReceiptList>;

export const MetalLot = Schema.Struct({
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  id: Schema.String,
  metal: Metal,
  name: Schema.String,
  /** Pieces in the lot. */
  quantity: Schema.Number,
  unitWeight: Schema.Number,
  weightUnit: MetalWeightUnit,
  purity: Schema.Number,
  /** Fine metal in the lot, troy ounces. */
  fineOunces: Schema.Number,
  /** Spot price of one fine troy ounce. */
  price: Schema.Number,
  priceCurrency: Schema.String,
  priceSource: InvestmentPriceSource,
  /** When the price was quoted, so the UI can say how old it is. */
  pricedAt: Schema.NullOr(Timestamp),
  /** Melt value in the workspace currency. */
  value: Schema.Number,
  /** No exchange rate to the workspace currency: `value` and `dealerValue` are 0 only because they are unknown. */
  noRate: Schema.optional(Schema.Boolean),
  acquiredOn: Schema.NullOr(DateOnly),
  counterparty: Schema.NullOr(Schema.String),
  /** What was paid, as entered and in the workspace currency. */
  costTotal: Schema.NullOr(Schema.Number),
  costCurrency: Schema.NullOr(Schema.String),
  cost: Schema.NullOr(Schema.Number),
  /** value − cost; null when the lot has no recorded cost. */
  gain: Schema.NullOr(Schema.Number),
  /** What one fine ounce cost, the number people compare lots by. */
  costPerOunce: Schema.NullOr(Schema.Number),
  /** Paid over the melt value on the day it was bought, and as a share of it. */
  premium: Schema.NullOr(Schema.Number),
  premiumPercent: Schema.NullOr(Schema.Number),
  /** Melt value less what a dealer keeps: what selling would actually bring. */
  dealerValue: Schema.Number,
  /** Dealer value against cost, in percent; null without a cost. */
  roi: Schema.NullOr(Schema.Number),
  /** Germany only: the day a private sale stops being taxable (§ 23 EStG). */
  taxFreeFrom: Schema.NullOr(DateOnly),
  /** Where the photo of the lot is served from; null when there is none. */
  photoUrl: Schema.NullOr(Schema.String),
  storageLocation: Schema.NullOr(Schema.String),
  /** What it is insured for, as entered and in the workspace currency. */
  insuredValue: Schema.NullOr(Schema.Number),
  insuredCurrency: Schema.NullOr(Schema.String),
  insured: Schema.NullOr(Schema.Number),
  receipt: Schema.NullOr(MetalReceipt),
  /** Whose metal it is; a tax return belongs to a person, not to a workspace. */
  ownerUserId: Schema.NullOr(Schema.String),
});
export type MetalLot = Wire<typeof MetalLot>;

/** `value`, `dealerValue`, `cost` and `gain` are null while one of the lots has no exchange rate. */
export const MetalTotals = Schema.Struct({
  metal: Metal,
  fineOunces: Schema.Number,
  price: Schema.Number,
  /** The oldest quote among the lots. */
  pricedAt: Schema.NullOr(Timestamp),
  value: Schema.NullOr(Schema.Number),
  cost: Schema.NullOr(Schema.Number),
  gain: Schema.NullOr(Schema.Number),
  /** Average cost of a fine ounce across the lots with a purchase price. */
  costPerOunce: Schema.NullOr(Schema.Number),
  /** Lots without a purchase price: left out of the gain, which would call them all profit. */
  unpricedLots: Schema.Number,
  dealerValue: Schema.NullOr(Schema.Number),
  /** Percent below spot a dealer pays for this metal. */
  dealerDiscount: Schema.Number,
  /** Result of the sales already made, in the workspace currency; null while a sale has no rate. */
  realized: Schema.NullOr(Schema.Number),
});
export type MetalTotals = Wire<typeof MetalTotals>;

export const MetalSale = Schema.Struct({
  id: Schema.String,
  metal: Metal,
  lotName: Schema.String,
  quantity: Schema.Number,
  fineOunces: Schema.Number,
  /** In the workspace currency; null when the sale's currency has no rate on the day sold. */
  proceeds: Schema.NullOr(Schema.Number),
  proceedsCurrency: Schema.String,
  costBasis: Schema.NullOr(Schema.Number),
  /** The cost was entered in a currency with no rate on the day bought: its result is unknown, not left out. */
  costNoRate: Schema.optionalKey(Schema.Boolean),
  /** The currency that cost was entered in, given with `costNoRate`. */
  costCurrency: Schema.optionalKey(Schema.String),
  /** proceeds − cost basis, in the workspace currency; null when either is unknown. */
  realized: Schema.NullOr(Schema.Number),
  soldOn: DateOnly,
  /** The day the sold pieces were bought; null when the lot never said. */
  acquiredOn: Schema.NullOr(DateOnly),
  counterparty: Schema.NullOr(Schema.String),
  ownerUserId: Schema.NullOr(Schema.String),
});
export type MetalSale = Wire<typeof MetalSale>;

/** `GET /metals`. */
/** `value`, `dealerValue`, `cost` and `gain` are null while one of the lots has no exchange rate. */
export const MetalsSummary = Schema.Struct({
  currency: Schema.String,
  value: Schema.NullOr(Schema.Number),
  cost: Schema.NullOr(Schema.Number),
  /** Value less cost of the lots with a purchase price. */
  gain: Schema.NullOr(Schema.Number),
  /** Lots without a purchase price, left out of `gain`. */
  unpricedLots: Schema.Number,
  dealerValue: Schema.NullOr(Schema.Number),
  realized: Schema.NullOr(Schema.Number),
  /** What the lots are insured for in total; zero when nobody filled it in, null without a rate. */
  insured: Schema.NullOr(Schema.Number),
  /** The currencies a lot or a sale could not be converted from, and the first day each needs. */
  missing: Schema.Array(MissingRate),
  byMetal: Schema.Array(MetalTotals),
  lots: Schema.Array(MetalLot),
  sales: Schema.Array(MetalSale),
  dealerDiscount: Schema.Struct({
    XAU: Schema.Number,
    XAG: Schema.Number,
    XPT: Schema.Number,
    XPD: Schema.Number,
  }),
  /** The balance-sheet account the lots sit on; null until the first lot. */
  accountId: Schema.NullOr(Schema.String),
  /** Country the workspace files tax in, so the UI knows whose rules apply. */
  jurisdiction: Schema.NullOr(Schema.String),
});
export type MetalsSummary = Wire<typeof MetalsSummary>;

/** What a dealer pays below spot, in percent, per metal. */
export const MetalDealerDiscounts = Schema.Struct({
  XAU: Schema.Number,
  XAG: Schema.Number,
  XPT: Schema.Number,
  XPD: Schema.Number,
});
export type MetalDealerDiscounts = Wire<typeof MetalDealerDiscounts>;

/** `PATCH /metals/settings`. */
export const MetalSettings = Schema.Struct({ dealerDiscount: MetalDealerDiscounts });
export type MetalSettings = Wire<typeof MetalSettings>;

/** `POST /metals/lots/:id/sell`: the sale, and what is left of the lot (null when sold out). */
export const MetalSaleResult = Schema.Struct({
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  sale: MetalSale,
  lot: Schema.NullOr(MetalLot),
});
export type MetalSaleResult = Wire<typeof MetalSaleResult>;
