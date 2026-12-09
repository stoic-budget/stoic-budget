import * as Schema from 'effect/Schema';
import { DateOnlyInput } from '../common/requests';
import { MissingRate, type Wire } from '../common/wire';

/**
 * `GET /reports/top-leaderboard`: the Top categories, Top payees and Top spenders tables.
 * The rows are the ones the reports count (`countedTransactions`), each converted at its own
 * day's rate and rounded on its own before they are added, so a total here is the report's.
 */
export const TopLeaderboardQuery = Schema.Struct({
  /** A table row is a category, a counterparty or the bank statements come from. */
  groupBy: Schema.Literals(['category', 'payee', 'statement']),
  /** Spending takes refunds off; income leaves them out. */
  type: Schema.Literals(['expense', 'income']),
  dateFrom: DateOnlyInput,
  dateTo: DateOnlyInput,
  /** A row's `id`: the answer then also lists the operations behind it. */
  rowId: Schema.optional(Schema.String),
});
export type TopLeaderboardQuery = Wire<typeof TopLeaderboardQuery>;

const SourceChannel = Schema.Literals(['bank', 'receipt', 'crypto']);
const Comparison = Schema.Struct({
  delta: Schema.Number,
  percentage: Schema.Number,
  trend: Schema.Literals(['up', 'down', 'flat']),
});

const Totals = Schema.Struct({
  total: Schema.Number,
  /** Counted rows are all transactions: the whole total. */
  statementTotal: Schema.Number,
  /** Scans are transactions once approved: nothing is counted apart from its row. */
  receiptTotal: Schema.Number,
  /** Rows (documents for `statement`). */
  operations: Schema.Number,
});

export const TopLeaderboard = Schema.Struct({
  /** The workspace currency every figure is in. */
  currency: Schema.String,
  type: Schema.Literals(['expense', 'income']),
  groupBy: Schema.Literals(['category', 'payee', 'statement']),
  dateFrom: Schema.String,
  dateTo: Schema.String,
  /** Counted rows in the period: known even while the totals are not. */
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
