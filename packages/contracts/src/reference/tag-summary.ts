import * as Schema from 'effect/Schema';
import { DateOnly, MissingRate, type Wire } from '../common/wire';
import { StorageTag } from '../storage/storage';

const Amount = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  amount: Schema.NullOr(Schema.Number),
  count: Schema.Number,
});

/**
 * `GET /tags/:id/summary`: the tag page, over all time. Counted as Reports'
 * By tag counts (confirmed rows, no transfers, another member's private rows
 * left out, each currency at its current rate); a row with two tags counts
 * fully on both pages.
 */
export const TagSummary = Schema.Struct({
  tag: StorageTag,
  currency: Schema.String,
  /**
   * Null while a row it holds has no rate for its currency (see `missingRates`), as is every
   * month, category, payee and year figure holding such a row; the others stay.
   */
  spent: Schema.NullOr(Schema.Number),
  received: Schema.NullOr(Schema.Number),
  /** Received less spent. */
  net: Schema.NullOr(Schema.Number),
  /** The first and the last day a counted row carries the tag; null when none does. */
  firstDate: Schema.NullOr(DateOnly),
  lastDate: Schema.NullOr(DateOnly),
  /**
   * What the months, categories and payees add up: the larger of the two sides, by the rows that
   * have a rate. A figure below that holds a row with no rate is null.
   */
  direction: Schema.NullOr(Schema.Literals(['expense', 'income'])),
  /** The `direction` side by month, from its first month to its last, oldest first, at most the last 24. */
  months: Schema.Array(
    Schema.Struct({ month: Schema.String, amount: Schema.NullOr(Schema.Number) }),
  ),
  /** By the row's own category, largest first; a null id for rows without one. */
  categories: Schema.Array(
    Schema.Struct({
      id: Schema.NullOr(Schema.String),
      name: Schema.NullOr(Schema.String),
      amount: Schema.NullOr(Schema.Number),
    }),
  ),
  /** The largest payees, largest first. */
  topPayees: Schema.Array(Amount),
  /** Days from the last counted row to today; null when no row carries the tag. */
  daysSinceLast: Schema.NullOr(Schema.Number),
  /** The longest run of days without a `direction` row, between the first and today. */
  longestGapDays: Schema.NullOr(Schema.Number),
  /** The `direction` side by calendar year, oldest first. */
  years: Schema.Array(
    Schema.Struct({
      year: Schema.Number,
      amount: Schema.NullOr(Schema.Number),
      count: Schema.Number,
    }),
  ),
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  /** Currencies left out of every figure because no rate was found for them. */
  missingRates: Schema.Array(Schema.String),
});
export type TagSummary = Wire<typeof TagSummary>;
