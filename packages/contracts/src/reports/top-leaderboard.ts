import * as Schema from 'effect/Schema';
import { DateOnlyInput } from '../common/requests';
import { MissingRate, type Wire } from '../common/wire';

/**
 * `GET /reports/top-leaderboard`: the Top categories, Top payees, Top spenders and Top tags tables.
 * The rows are the ones the reports count (`countedTransactions`), each converted at its own
 * day's rate and rounded on its own before they are added, so a total here is the report's.
 *
 * By `tag` a row is filed under every tag it carries (its own, its statement's, its receipt's),
 * so a row with two tags is in both tag rows and each tag row sums it. The overall `totals.total`
 * and `operations` (and `count`) count each underlying row once, not once per tag, so the total is
 * not the sum of the tag rows; a row with no tag is left out of every figure, and a currency
 * with no rate blocks the figures only when a tagged row is in it.
 */
export const TopLeaderboardQuery = Schema.Struct({
  /** A table row is a category, a counterparty, the bank statements come from, or a tag. */
  groupBy: Schema.Literals(['category', 'payee', 'statement', 'tag']),
  /** Spending takes refunds off; income leaves them out. */
  type: Schema.Literals(['expense', 'income']),
  dateFrom: DateOnlyInput,
  dateTo: DateOnlyInput,
  /** A row's `id`: the answer then also lists the operations behind it. */
  rowId: Schema.optional(Schema.String),
});
export type TopLeaderboardQuery = Wire<typeof TopLeaderboardQuery>;

const SourceChannel = Schema.Literals(['bank', 'receipt', 'crypto', 'manual']);
const Comparison = Schema.Struct({
  delta: Schema.Number,
  percentage: Schema.Number,
  trend: Schema.Literals(['up', 'down', 'flat']),
});

const Totals = Schema.Struct({
  total: Schema.Number,
  /** Counted rows are all transactions: the whole total. */
  statementTotal: Schema.Number,
  /**
   * The part of the total that a receipt documents (attached to the row, or its scan created the
   * row's statement), at the same rates as the total: never a figure beside it that left a row out.
   */
  receiptTotal: Schema.Number,
  /** Rows (documents for `statement`). */
  operations: Schema.Number,
});

export const TopLeaderboard = Schema.Struct({
  /** The workspace currency every figure is in. */
  currency: Schema.String,
  type: Schema.Literals(['expense', 'income']),
  groupBy: Schema.Literals(['category', 'payee', 'statement', 'tag']),
  dateFrom: Schema.String,
  dateTo: Schema.String,
  /** Counted rows in the period (by tag: the tagged ones, once each): known even while the totals are not. */
  count: Schema.Number,
  /** What to fix for the figures: each currency with the earliest day a manual rate must cover. */
  missing: Schema.Array(MissingRate),
  /** Null while a currency has no rate for its day: never the smaller sum. */
  totals: Schema.NullOr(Totals),
  /** Against the period of the same length just before; null while either has no known total. */
  comparison: Schema.NullOr(
    Schema.Struct({
      total: Comparison,
      statementTotal: Comparison,
      receiptTotal: Comparison,
      operations: Comparison,
    }),
  ),
  /** What leaves `comparison` null when it is the period before that has no rate. */
  previousMissing: Schema.optionalKey(Schema.Array(MissingRate)),
  /** Largest first. Empty while a rate is missing. */
  rows: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      label: Schema.String,
      color: Schema.NullOr(Schema.String),
      icon: Schema.NullOr(Schema.String),
      sourceChannel: SourceChannel,
      count: Schema.Number,
      total: Schema.Number,
      average: Schema.Number,
      lastDate: Schema.String,
    }),
  ),
  /** The operations of the `rowId` row, newest first, in their own currency; at most 120. */
  records: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      date: Schema.String,
      sourceChannel: SourceChannel,
      amount: Schema.Number,
      currency: Schema.String,
    }),
  ),
});
export type TopLeaderboard = Wire<typeof TopLeaderboard>;
