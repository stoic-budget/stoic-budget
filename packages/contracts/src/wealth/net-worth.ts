import * as Schema from 'effect/Schema';
import { DateOnly, MissingRate, type Wire } from '../common/wire';
import { Metal } from './metals';
import { PropertyLine } from './properties';

export const NetWorthRange = Schema.Literals([
  '1d',
  '30d',
  '90d',
  '180d',
  'ytd',
  '1y',
  '3y',
  '5y',
  'all',
]);
export type NetWorthRange = Wire<typeof NetWorthRange>;

export const CapitalRole = Schema.Literals(['income', 'neutral', 'drain']);
export type CapitalRole = Wire<typeof CapitalRole>;

export const RiskLevel = Schema.Literals(['low', 'medium', 'high']);
export type RiskLevel = Wire<typeof RiskLevel>;

/** A null figure is a day that holds an amount with no exchange rate: a gap, never a smaller sum. */
export const NetWorthPoint = Schema.Struct({
  date: DateOnly,
  value: Schema.NullOr(Schema.Number),
  /** The two sides of the day, so the chart can show what the net hides. */
  assets: Schema.NullOr(Schema.Number),
  liabilities: Schema.NullOr(Schema.Number),
});
export type NetWorthPoint = Wire<typeof NetWorthPoint>;

export const NetWorthBreakdownItem = Schema.Struct({
  code: Schema.String,
  name: Schema.String,
  amount: Schema.Number,
  percent: Schema.Number,
});
export type NetWorthBreakdownItem = Wire<typeof NetWorthBreakdownItem>;

/** One bucket of a classification split. `key` is null for what is unlabelled. */
export const NetWorthClassificationItem = Schema.Struct({
  key: Schema.NullOr(Schema.String),
  amount: Schema.Number,
  percent: Schema.Number,
});
export type NetWorthClassificationItem = Wire<typeof NetWorthClassificationItem>;

/** An asset line the user can classify, with what it is currently worth. */
export const NetWorthAssetLine = Schema.Struct({
  id: Schema.String,
  code: Schema.String,
  name: Schema.String,
  amount: Schema.NullOr(Schema.Number),
  capitalRole: Schema.NullOr(CapitalRole),
  riskLevel: Schema.NullOr(RiskLevel),
  /** False for cash, whose risk is fixed rather than chosen. */
  isClassifiable: Schema.Boolean,
});
export type NetWorthAssetLine = Wire<typeof NetWorthAssetLine>;

/** What one line, or the rates, did to the number over the window. */
export const NetWorthAttributionRow = Schema.Struct({
  id: Schema.String,
  code: Schema.String,
  name: Schema.String,
  amount: Schema.NullOr(Schema.Number),
});
export type NetWorthAttributionRow = Wire<typeof NetWorthAttributionRow>;

/** `adjustment`: balance adjustments, a balance made to match the bank's, no money moved. */
export const NetWorthChangeKind = Schema.Literals(['money', 'adjustment', 'revaluation', 'fx']);
export type NetWorthChangeKind = Wire<typeof NetWorthChangeKind>;

/**
 * Where the change over the window came from. Both lists add up to `change`
 * exactly: one answers "which of my things moved", the other "was it me or
 * was it the market".
 */
export const NetWorthAttribution = Schema.Struct({
  byAccount: Schema.Array(NetWorthAttributionRow),
  byKind: Schema.Array(
    Schema.Struct({ kind: NetWorthChangeKind, amount: Schema.NullOr(Schema.Number) }),
  ),
  /** Currencies a contribution had no rate for: the kinds are then null, as the split is unknown. */
  missing: Schema.Array(MissingRate),
});
export type NetWorthAttribution = Wire<typeof NetWorthAttribution>;

/**
 * What came in over the window and what share of it was kept. `rate` is null
 * when nothing came in: a share of nothing is not zero, it is nothing to say.
 */
export const NetWorthSavings = Schema.Struct({
  income: Schema.NullOr(Schema.Number),
  kept: Schema.NullOr(Schema.Number),
  rate: Schema.NullOr(Schema.Number),
  /** Currencies income had no rate for: `income` and `rate` are then null. */
  missing: Schema.Array(MissingRate),
});
export type NetWorthSavings = Wire<typeof NetWorthSavings>;

/**
 * The same net worth measured in troy ounces of a metal: the money figures
 * divided by the spot price of the day each point belongs to, never by today's.
 */
export const NetWorthDenominated = Schema.Struct({
  metal: Metal,
  unit: Schema.Literal('ozt'),
  current: Schema.NullOr(Schema.Number),
  previous: Schema.NullOr(Schema.Number),
  change: Schema.NullOr(Schema.Number),
  changePercent: Schema.NullOr(Schema.Number),
  series: Schema.Array(NetWorthPoint),
});
export type NetWorthDenominated = Wire<typeof NetWorthDenominated>;

/**
 * The fixed groups a summary of everything owned and owed is told in, the
 * same whichever chart of accounts the workspace keeps; listed in display order.
 */
export const NetWorthGroupKey = Schema.Literals([
  'cash',
  'investments',
  'crypto',
  'retirement',
  'real_estate',
  'vehicles',
  'other_assets',
  'credit_cards',
  'loans',
  'mortgage',
  'other_liabilities',
]);
export type NetWorthGroupKey = Wire<typeof NetWorthGroupKey>;

/** One group with its value over the window; `series` follows the dates of the response's own `series`. */
export const NetWorthGroup = Schema.Struct({
  key: NetWorthGroupKey,
  side: Schema.Literals(['asset', 'liability']),
  amount: Schema.NullOr(Schema.Number),
  changePercent: Schema.NullOr(Schema.Number),
  series: Schema.Array(Schema.NullOr(Schema.Number)),
  lines: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      code: Schema.String,
      name: Schema.String,
      amount: Schema.NullOr(Schema.Number),
    }),
  ),
});
export type NetWorthGroup = Wire<typeof NetWorthGroup>;

/** `GET /reports/net-worth`. */
export const NetWorthResponse = Schema.Struct({
  range: NetWorthRange,
  /** The window actually charted, which a custom `from`/`to` decides. */
  from: DateOnly,
  to: DateOnly,
  currency: Schema.String,
  /** The headline figures are null while a currency has no rate at all: see `missingRates`. */
  current: Schema.NullOr(Schema.Number),
  previous: Schema.NullOr(Schema.Number),
  change: Schema.NullOr(Schema.Number),
  changePercent: Schema.NullOr(Schema.Number),
  assetsTotal: Schema.NullOr(Schema.Number),
  liabilitiesTotal: Schema.NullOr(Schema.Number),
  series: Schema.Array(NetWorthPoint),
  breakdown: Schema.Array(NetWorthBreakdownItem),
  byRisk: Schema.Array(NetWorthClassificationItem),
  byRole: Schema.Array(NetWorthClassificationItem),
  /** Share of assets sitting in medium or high risk. */
  riskyPercent: Schema.NullOr(Schema.Number),
  assetLines: Schema.Array(NetWorthAssetLine),
  /**
   * Currencies an amount from `from` on was left out of the headline figures for (current,
   * change, the chart), because no rate to `currency` was found. A balance before its currency's
   * first quote is valued at that quote, so counted: see `firstQuoteCarried`. The savings line and
   * the split of the change name their own in `savings.missing` and `attribution.missing`.
   */
  missingRates: Schema.Array(Schema.String),
  /** Each of those, with the first day a rate is missing from. */
  missing: Schema.Array(MissingRate),
  /** Gaps before `from`: they leave the all-time high, taken over the whole history, unknown. */
  allTimeHighMissing: Schema.Array(MissingRate),
  /** Currencies valued on a day in the window at a first quote stored later, and that quote's day. */
  firstQuoteCarried: Schema.Array(Schema.Struct({ currency: Schema.String, firstQuote: DateOnly })),
  /** The account ids left out, echoed back so the page can show what is hidden. */
  excluded: Schema.Array(Schema.String),
  /** Active accounts set not to count in net worth: left out of every figure here. */
  accountsLeftOut: Schema.Number,
  /** What made the change over the window, by line and by cause. */
  attribution: NetWorthAttribution,
  savings: NetWorthSavings,
  /** Present only when the caller asked to see the figures in metal. */
  denominated: Schema.optional(Schema.NullOr(NetWorthDenominated)),
  /** The highest sampled net worth over the whole history, and when. */
  allTimeHigh: Schema.NullOr(Schema.Struct({ value: Schema.Number, date: DateOnly })),
  /** Investment holdings by asset class; cash and the other sheet lines keep their own buckets. */
  byAssetClass: Schema.Array(NetWorthClassificationItem),
  /** Assets, then debts, by group, each with its own trend. */
  groups: Schema.Array(NetWorthGroup),
  /** Real estate and vehicles with what is owed on them; a view, never added to the total. */
  properties: Schema.Array(PropertyLine),
});
export type NetWorthResponse = Wire<typeof NetWorthResponse>;
