import * as Schema from 'effect/Schema';
import { MissingRate, Timestamp, type Wire } from '../common/wire';
import { HoldingCountry, HoldingLookThrough, HoldingRegion, HoldingSector } from './allocation';
import { PriceHealth } from './price-history';

/** Crypto is deliberately absent: coins live in crypto wallets, nowhere else. */
export const InvestmentAssetClass = Schema.Literals([
  'stock',
  'etf',
  'fund',
  'bond',
  'cash',
  'real_estate',
  'metal',
  'other',
]);
export type InvestmentAssetClass = Wire<typeof InvestmentAssetClass>;

/** Whether a price was typed in or fetched from a quote. */
export const InvestmentPriceSource = Schema.Literals(['manual', 'auto']);
export type InvestmentPriceSource = Wire<typeof InvestmentPriceSource>;

export const InvestmentHolding = Schema.Struct({
  id: Schema.String,
  symbol: Schema.NullOr(Schema.String),
  name: Schema.String,
  assetClass: InvestmentAssetClass,
  quantity: Schema.Number,
  price: Schema.Number,
  priceCurrency: Schema.String,
  priceSource: InvestmentPriceSource,
  pricedAt: Schema.NullOr(Timestamp),
  /** quantity × price in the workspace currency. */
  value: Schema.Number,
  /** No exchange rate to the workspace currency: `value` is 0 only because it is unknown, and is left out of the totals. */
  noRate: Schema.optional(Schema.Boolean),
  /** The quantity comes from the holding's trades and is not typed in. */
  hasTrades: Schema.Boolean,
  /** How the symbol's daily closes are doing; null for a holding without a symbol. */
  priceHealth: Schema.NullOr(PriceHealth),
  sector: Schema.NullOr(HoldingSector),
  region: Schema.NullOr(HoldingRegion),
  country: Schema.NullOr(HoldingCountry),
  /** A fund's own breakdown; it outweighs the single values above where it has one. */
  lookThrough: Schema.NullOr(HoldingLookThrough),
});
export type InvestmentHolding = Wire<typeof InvestmentHolding>;

/** One row of `GET /investments`. */
export const InvestmentAccount = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  kind: Schema.Literals(['investment', 'retirement']),
  currency: Schema.String,
  /** Null while a holding has no rate: the others would be a part, not the account. */
  value: Schema.NullOr(Schema.Number),
  /** These four are null while a flow of the account is in a currency with no rate. */
  /** Sum of the expenses linked to this account as contributions. */
  contributed: Schema.NullOr(Schema.Number),
  /** Money taken back out of the account to the user's own cash. */
  withdrawn: Schema.NullOr(Schema.Number),
  /** Dividends and interest the account paid out. */
  income: Schema.NullOr(Schema.Number),
  /** Contributed less withdrawn: what the user still has in it. */
  netInvested: Schema.NullOr(Schema.Number),
  /** Value less net invested, plus what it paid out; null while a holding has no rate, as the value leaves it out. */
  gain: Schema.NullOr(Schema.Number),
  holdings: Schema.Array(InvestmentHolding),
  /** The currencies of flows and holdings with no rate, each with the first day one needs it. */
  missing: Schema.Array(MissingRate),
});
export type InvestmentAccount = Wire<typeof InvestmentAccount>;

export const InvestmentAccountList = Schema.Array(InvestmentAccount);
export type InvestmentAccountList = Wire<typeof InvestmentAccountList>;

/**
 * `POST /investments/contributions` and `DELETE /investments/contributions/:transactionId`:
 * the expense row with its link to the account, set or cleared.
 */
export const InvestmentContribution = Schema.Struct({
  id: Schema.String,
  investmentAccountId: Schema.NullOr(Schema.String),
  transferPairId: Schema.NullOr(Schema.String),
  transferPairKind: Schema.NullOr(
    Schema.Literals(['transfer', 'reimbursement', 'investment', 'adjustment']),
  ),
});
export type InvestmentContribution = Wire<typeof InvestmentContribution>;
