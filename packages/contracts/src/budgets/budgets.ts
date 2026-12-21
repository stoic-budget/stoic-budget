import * as Schema from 'effect/Schema';
import { DateOnly, DecimalString, MissingRate, Timestamp, type Wire } from '../common/wire';
import { CategoryRef } from '../reference/reference';

export const BudgetPeriodType = Schema.Literals(['weekly', 'monthly', 'quarterly', 'annual']);
export type BudgetPeriodType = Wire<typeof BudgetPeriodType>;

export const BudgetRolloverMode = Schema.Literals(['none', 'carry', 'refill']);
export type BudgetRolloverMode = Wire<typeof BudgetRolloverMode>;

/** One row of `GET /budgets`: the budget, its category and the current period's figures. */
export const BudgetItem = Schema.Struct({
  id: Schema.String,
  workspaceId: Schema.String,
  name: Schema.String,
  categoryId: Schema.String,
  category: CategoryRef,
  limitAmount: DecimalString,
  currency: Schema.String,
  periodType: BudgetPeriodType,
  rolloverMode: BudgetRolloverMode,
  currentPeriodStart: DateOnly,
  /** The window the budget applies in; both null means it runs forever. */
  startsOn: Schema.NullOr(DateOnly),
  endsOn: Schema.NullOr(DateOnly),
  /** The goal this budget serves; null when it stands on its own. */
  goalId: Schema.NullOr(Schema.String),
  createdById: Schema.NullOr(Schema.String),
  createdAt: Timestamp,
  updatedAt: Timestamp,
  /** Null while a row in the period has no rate (see `missing`): never the smaller sum. */
  spentAmount: Schema.NullOr(Schema.Number),
  percentUsed: Schema.NullOr(Schema.Number),
  /** What the period has to spend once rollover is settled; equals the limit without rollover. */
  availableAmount: Schema.NullOr(Schema.Number),
  /** availableAmount minus the limit: positive = leftover carried in, negative = overspend. */
  carriedAmount: Schema.NullOr(Schema.Number),
  /** Currencies with no rate to the budget's, each with the earliest day a manual rate must cover. */
  missing: Schema.Array(MissingRate),
  /**
   * Money covered from or to other budgets, per period (`end` is the period's last day;
   * `amount` is plus when received, minus when given). `availableAmount` already has them.
   */
  periodMoves: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      end: DateOnly,
      amount: Schema.Number,
      peerId: Schema.String,
    }),
  ),
  /** Whether today falls inside the budget's window. */
  isActive: Schema.Boolean,
  /**
   * First and last day of the period the figures cover, cut to the budget's
   * window; null when the window misses that period. The card counts the days
   * left from these rather than assuming a calendar month.
   */
  periodStart: Schema.NullOr(DateOnly),
  periodEnd: Schema.NullOr(DateOnly),
  /**
   * Spending in currencies with no rate to the budget's on its day: left out
   * of spentAmount rather than counted one to one, and shown as a note.
   */
  unconvertedSpending: Schema.Array(
    Schema.Struct({ currency: Schema.String, amount: Schema.Number }),
  ),
  /**
   * The category's spending earlier in the current period than `startsOn`,
   * per currency as booked: outside the budget, and shown as a note.
   */
  beforeStartSpending: Schema.Array(
    Schema.Struct({ currency: Schema.String, amount: Schema.Number }),
  ),
  /**
   * Charges of active subscriptions paid from this budget that still fall in
   * the current period, from today to its end, in the budget's currency.
   * Already-paid ones are in spentAmount (their rows carry the category).
   */
  subscriptionReserve: Schema.Struct({
    /** Null while one of the charges has no rate to the budget's currency (named in `missing`). */
    amount: Schema.NullOr(Schema.Number),
    items: Schema.Array(
      Schema.Struct({
        subscriptionId: Schema.String,
        vendorName: Schema.String,
        amount: Schema.NullOr(Schema.Number),
      }),
    ),
  }),
});
export type BudgetItem = Wire<typeof BudgetItem>;

export const BudgetList = Schema.Array(BudgetItem);
export type BudgetList = Wire<typeof BudgetList>;

/** `GET /budgets/impact`: what a planned expense would do to budgets and the account. */
export const BudgetImpact = Schema.Struct({
  budgets: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      categoryName: Schema.NullOr(Schema.String),
      currency: Schema.String,
      /** The figures are null while a row has no rate: whether it exceeds is then unknown (null). */
      availableAmount: Schema.NullOr(Schema.Number),
      spentAmount: Schema.NullOr(Schema.Number),
      remainingAfter: Schema.NullOr(Schema.Number),
      exceeds: Schema.NullOr(Schema.Boolean),
    }),
  ),
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  /** The entry's currency, when it has no rate into one of these budgets. */
  missingRates: Schema.optional(Schema.Array(Schema.String)),
  account: Schema.NullOr(
    Schema.Struct({
      walletId: Schema.String,
      name: Schema.String,
      currency: Schema.String,
      balance: Schema.Number,
      balanceAfter: Schema.Number,
      overdraws: Schema.Boolean,
    }),
  ),
});
export type BudgetImpact = Wire<typeof BudgetImpact>;

/**
 * `GET /budgets/left-to-spend`: what every budget still allows in a month, in
 * the workspace's currency. Weekly, quarterly and yearly budgets give the share of their
 * money whose days fall in the month; each row is spent once. `budgeted` is
 * false when no budget governs the month. `unconverted` names currencies with
 * no rate, left out rather than counted one to one.
 */
export const LeftToSpend = Schema.Struct({
  month: Schema.String,
  currency: Schema.String,
  budgeted: Schema.Boolean,
  /** The last day the figures count (`YYYY-MM-DD`): the month's, or the pay period's. */
  periodEnd: Schema.optionalKey(Schema.String),
  /** The three are null while a currency has no rate (see `unconverted`): never a smaller sum. */
  allowed: Schema.NullOr(Schema.Number),
  spent: Schema.NullOr(Schema.Number),
  left: Schema.NullOr(Schema.Number),
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  unconverted: Schema.Array(Schema.String),
});
export type LeftToSpend = Wire<typeof LeftToSpend>;

/** Null for a class holding a row or a limit with no rate (see `StoicBalance.missing`). */
const StoicSplit = Schema.Struct({
  necessity: Schema.NullOr(Schema.Number),
  work: Schema.NullOr(Schema.Number),
  virtue: Schema.NullOr(Schema.Number),
  leisure: Schema.NullOr(Schema.Number),
  unclassified: Schema.NullOr(Schema.Number),
});

/** `GET /budgets/stoic-balance`: intended against actual spending, by Stoic class. */
export const StoicBalance = Schema.Struct({
  currency: Schema.String,
  /** Currencies with no rate: the figures that would hold their money are null; the page shows none. */
  missing: Schema.Array(MissingRate),
  months: Schema.Array(
    Schema.Struct({
      month: Schema.String,
      monthsAgo: Schema.Number,
      intended: StoicSplit,
      actual: StoicSplit,
      overBudgetCategoryIds: Schema.Array(Schema.String),
      spentByCategory: Schema.Record(Schema.String, Schema.NullOr(Schema.Number)),
      limitByCategory: Schema.Record(Schema.String, Schema.NullOr(Schema.Number)),
    }),
  ),
  categories: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      parentId: Schema.NullOr(Schema.String),
      stoicClass: Schema.NullOr(Schema.Literals(['necessity', 'work', 'virtue', 'leisure'])),
      source: Schema.NullOr(Schema.Literals(['user', 'suggested'])),
      helpsOthers: Schema.Boolean,
      helpsOthersSource: Schema.Literals(['user', 'suggested']),
      spent: Schema.NullOr(Schema.Number),
      active: Schema.Boolean,
      budgeted: Schema.Boolean,
    }),
  ),
});
export type StoicBalance = Wire<typeof StoicBalance>;

/** `GET /budgets/plan-streak`: whole months in a row that ended within the plan (0 when none). */
export const PlanStreak = Schema.Struct({ months: Schema.Number });
export type PlanStreak = Wire<typeof PlanStreak>;
