import * as Schema from 'effect/Schema';
import { MissingRate, type Wire } from '../common/wire';

/**
 * One slice of a pie on the All transactions page. `key` is stable (an id, or
 * the counterparty's name); `name` is what the legend shows. `value` is the
 * absolute amount in the overview's currency.
 */
const OverviewSlice = Schema.Struct({
  key: Schema.String,
  name: Schema.String,
  value: Schema.Number,
});

/**
 * `GET /transactions/overview`: what the period's money was spent on, which
 * accounts it left and where it went, plus how many rows each of the last twelve
 * months holds. Slices count confirmed rows only; month counts follow the list.
 */
export const TransactionsOverview = Schema.Struct({
  currency: Schema.String,
  /** Currencies with no rate on a row's day: those rows are left out of every slice. */
  missing: Schema.Array(MissingRate),
  categories: Schema.Array(OverviewSlice),
  sources: Schema.Array(OverviewSlice),
  destinations: Schema.Array(OverviewSlice),
  months: Schema.Array(Schema.Struct({ month: Schema.String, count: Schema.Number })),
});
export type TransactionsOverview = Wire<typeof TransactionsOverview>;

/**
 * `GET /transactions/totals`: how many rows a filter (or a selection) holds and what
 * they add up to, one total per currency. Counted as every income and spending
 * figure is; the rows left out are named, not hidden.
 */
export const TransactionTotals = Schema.Struct({
  /** Every row the filter holds that the viewer may see, counted or not. */
  rows: Schema.Number,
  /** Moves between own accounts: in neither total. */
  transfers: Schema.Number,
  /** Rows still waiting in Review. */
  unconfirmed: Schema.Number,
  /** Rows left out of budgets and totals on purpose. */
  excluded: Schema.Number,
  /** Money moved to own accounts the app does not track, per currency: named, never dropped. */
  movedToOwn: Schema.Array(Schema.Struct({ currency: Schema.String, amount: Schema.Number })),
  currencies: Schema.Array(
    Schema.Struct({
      currency: Schema.String,
      /** Money out, a refund taking its share off. */
      spending: Schema.Number,
      income: Schema.Number,
    }),
  ),
});
export type TransactionTotals = Wire<typeof TransactionTotals>;
