import * as Schema from 'effect/Schema';
import { DateOnly, MissingRate, type Wire } from '../common/wire';

/**
 * `pending`: a row the bank still holds as pending, as money already gone (or
 * come) today. It counts in no balance yet, so the opening balance lacks it.
 */
export const ForecastEventKind = Schema.Literals([
  'payable',
  'subscription',
  'invoice',
  'goal',
  'income',
  'scenario',
  'pending',
]);
export type ForecastEventKind = Wire<typeof ForecastEventKind>;

export const ForecastEvent = Schema.Struct({
  date: DateOnly,
  label: Schema.String,
  /** Positive = money in, negative = money out. Workspace currency. */
  amount: Schema.Number,
  kind: ForecastEventKind,
  /** The row behind the event; `exclude` in a scenario names these. */
  sourceId: Schema.String,
  isOverdue: Schema.optional(Schema.Boolean),
});
export type ForecastEvent = Wire<typeof ForecastEvent>;

export const ForecastDay = Schema.Struct({
  date: DateOnly,
  inflow: Schema.Number,
  outflow: Schema.Number,
  everyday: Schema.Number,
  irregularIncome: Schema.Number,
  balance: Schema.Number,
});
export type ForecastDay = Wire<typeof ForecastDay>;

/** A payday the history repeats. */
export const ForecastRecurringIncome = Schema.Struct({
  label: Schema.String,
  /** What the latest paydays brought (median of the last three), so a raise shows. */
  amount: Schema.Number,
  intervalDays: Schema.Number,
  /** Monthly payers are paid on a day of the month, not every N days; null otherwise. */
  dayOfMonth: Schema.NullOr(Schema.Number),
  lastDate: DateOnly,
  /** Before today when the payday is late but still expected. */
  nextDate: DateOnly,
  occurrences: Schema.Number,
  sourceId: Schema.String,
});
export type ForecastRecurringIncome = Wire<typeof ForecastRecurringIncome>;

/** `GET /forecast`. */
export const ForecastResponse = Schema.Struct({
  currency: Schema.String,
  /** The business profile reads the runway, the home one safe-to-spend. */
  profile: Schema.Literals(['home', 'business']),
  horizonDays: Schema.Number,
  openingBalance: Schema.NullOr(Schema.Number),
  closingBalance: Schema.NullOr(Schema.Number),
  totalInflow: Schema.NullOr(Schema.Number),
  totalOutflow: Schema.NullOr(Schema.Number),
  totalEveryday: Schema.NullOr(Schema.Number),
  totalIrregularIncome: Schema.NullOr(Schema.Number),
  days: Schema.Array(ForecastDay),
  events: Schema.Array(ForecastEvent),
  lowestBalance: Schema.NullOr(Schema.Number),
  lowestBalanceDate: DateOnly,
  /** First day the projected balance goes negative, or null. */
  shortfallDate: Schema.NullOr(DateOnly),
  /** The same, read over the runway's span whatever the horizon. Older answers do not have it. */
  runwayShortfallDate: Schema.optionalKey(Schema.NullOr(DateOnly)),
  /** Committed items and paydays only, until the next payday (or the horizon). */
  safeToSpend: Schema.Struct({
    amount: Schema.NullOr(Schema.Number),
    untilDate: DateOnly,
    nextIncomeDate: Schema.NullOr(DateOnly),
  }),
  /** Months the opening balance lasts at the pace of the year ahead; null when not burning. */
  runwayMonths: Schema.NullOr(Schema.Number),
  /** The balance's change over the span the runway reads, and that span in days. */
  runwayChange: Schema.NullOr(Schema.Number),
  runwayDays: Schema.Number,
  /** What the everyday average was built from. */
  everydayMonthly: Schema.NullOr(Schema.Number),
  /** Income per month beyond the detected paydays, from the same history. */
  irregularIncomeMonthly: Schema.NullOr(Schema.Number),
  monthlyIncome: Schema.NullOr(Schema.Number),
  monthlyExpense: Schema.NullOr(Schema.Number),
  monthsObserved: Schema.Number,
  /**
   * Why the projection may be off: fewer full months of history than the
   * averages want, no everyday spending left beyond the subscriptions, or an
   * opening balance summed from rows because no account holds a real one.
   */
  caveats: Schema.Array(Schema.Literals(['shortHistory', 'noEverydaySpending', 'derivedBalance'])),
  recurringIncome: Schema.Array(ForecastRecurringIncome),
  /** Payables without a due date: owed, but not placeable on the curve. */
  unscheduledCommitted: Schema.NullOr(Schema.Number),
  /**
   * Money held for tax by the workspace's own rule (VAT collected, a share of
   * earnings, minus tax already paid). Already taken out of safe-to-spend. Null while a row it is
   * worked out from has no rate (named in `missingRates`).
   */
  taxReserve: Schema.optional(Schema.NullOr(Schema.Number)),
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  /**
   * Currencies with no rate to the workspace's. Only when there are any (#787). Then the projection is
   * unknown, not partial: the figures above are null and `days` and `events` are empty.
   */
  missingRates: Schema.optionalKey(Schema.Array(Schema.String)),
});
export type ForecastResponse = Wire<typeof ForecastResponse>;
