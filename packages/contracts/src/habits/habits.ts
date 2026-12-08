import * as Schema from 'effect/Schema';
import { DateOnly, type Wire } from '../common/wire';

/**
 * A figure is null when a row in it is in a currency with no rate that day (never a sum without it).
 * One of the viewer's habits on the Habits page and the dashboard widget, in
 * the workspace currency, counted as the tag page counts (confirmed rows, no
 * transfers): this month against the average of the twelve months before it.
 */
export const Habit = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  /** A Lucide icon, `lucide:<name>`. */
  icon: Schema.NullOr(Schema.String),
  currency: Schema.String,
  /** Spent in the month asked for (the current one unless `month` was given). */
  thisMonth: Schema.NullOr(Schema.Number),
  /** The average month of the twelve before it, quiet months counted as zero. */
  averageMonth: Schema.NullOr(Schema.Number),
  /** The last day a row carried the habit, up to the month asked for; null when none did. */
  lastDate: Schema.NullOr(DateOnly),
  /** Days from `lastDate` to today (or to the month's end, for a past month). */
  daysSince: Schema.NullOr(Schema.Number),
  /** Spent by month, the twelve months up to the one asked for, oldest first. */
  months: Schema.Array(
    Schema.Struct({ month: Schema.String, amount: Schema.NullOr(Schema.Number) }),
  ),
  /** The currencies with no rate behind a null figure, each with the day a manual rate must start. */
  missing: Schema.optionalKey(
    Schema.Array(Schema.Struct({ currency: Schema.String, firstDay: Schema.String })),
  ),
  /** The payees whose rows get the habit on their own. */
  payees: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
});
export type Habit = Wire<typeof Habit>;

/** `GET /habits`. */
export const HabitList = Schema.Array(Habit);
export type HabitList = Wire<typeof HabitList>;

/** `DELETE /habits/:id/payees/:payeeId`: what came off, for an undo to put back. */
export const HabitPayeeForgotten = Schema.Struct({
  transactionIds: Schema.Array(Schema.String),
  receiptIds: Schema.Array(Schema.String),
});
export type HabitPayeeForgotten = Wire<typeof HabitPayeeForgotten>;
