import * as Schema from 'effect/Schema';
import { MissingRate } from '../common/wire';
import type { Wire } from '../common/wire';

/**
 * `GET /categories/:id/summary`: the category page. Counted like the reports
 * count a category (confirmed rows, no transfers, each amount converted at its
 * own day's rate), subcategories included. Money back into a spending category
 * lowers it, as on every report.
 */
export const CategorySummary = Schema.Struct({
  currency: Schema.String,
  /** What the figures add up: income for an income category, spending for any other. */
  direction: Schema.Literals(['expense', 'income']),
  /** The last twelve months, oldest first, this one last. */
  months: Schema.Array(
    Schema.Struct({ month: Schema.String, amount: Schema.NullOr(Schema.Number) }),
  ),
  /** A figure is null when a row it adds up has no rate for its day (see `missingRates`). */
  thisMonth: Schema.NullOr(Schema.Number),
  /** Over the full months before this one that had any; null when none did. */
  averagePerMonth: Schema.NullOr(Schema.Number),
  lastYearTotal: Schema.NullOr(Schema.Number),
  /**
   * The twelve months by direct subcategory (a deeper one counts in its branch),
   * plus the rows filed on the category itself under its own id; empty when it has
   * no subcategories. Only what moved, largest first.
   */
  subcategories: Schema.Array(
    Schema.Struct({ id: Schema.String, name: Schema.String, amount: Schema.Number }),
  ),
  /** The largest payees of the twelve months, from rows the viewer may read. */
  topPayees: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      amount: Schema.Number,
      count: Schema.Number,
    }),
  ),
  /**
   * Rows of the other direction filed here, which the figures leave out (spending
   * in an income category, income in a spending one unless refunds are netted).
   */
  otherDirection: Schema.NullOr(Schema.Struct({ amount: Schema.Number })),
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  /** Currencies left out of every figure because no rate was found for their day. */
  missingRates: Schema.Array(Schema.String),
});
export type CategorySummary = Wire<typeof CategorySummary>;
