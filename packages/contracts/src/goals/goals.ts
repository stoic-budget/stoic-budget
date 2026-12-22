import * as Schema from 'effect/Schema';
import { BudgetPeriodType } from '../budgets/budgets';
import { MissingRate, Timestamp, type Wire } from '../common/wire';

/**
 * How the client draws the goal's picture. `preset` is a bundled tile; `photo`
 * is a stored file with the credit line a CC image needs.
 */
export const GoalCover = Schema.Union([
  Schema.Struct({ kind: Schema.Literal('preset'), preset: Schema.String }),
  Schema.Struct({
    kind: Schema.Literal('photo'),
    url: Schema.String,
    attribution: Schema.NullOr(Schema.String),
    sourceUrl: Schema.NullOr(Schema.String),
  }),
]);
export type GoalCover = Wire<typeof GoalCover>;

/**
 * How a goal that follows an account stands. `following`: its progress is the
 * account's balance in the goal's currency (never below zero). `archived`: the
 * account was archived, so the goal counts its contributions again.
 * `no_rate`: no exchange rate from the account's currency to the goal's, so the
 * balance cannot count and the progress is unknown (null), never zero or 1:1.
 */
export const GoalAccountStatus = Schema.Literals(['following', 'archived', 'no_rate']);
export type GoalAccountStatus = Wire<typeof GoalAccountStatus>;

export const GoalAccount = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  currency: Schema.String,
  /** The account's balance in its own currency, on the date the progress is read for; null while a row has no rate. */
  balance: Schema.NullOr(Schema.Number),
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  /** The currencies of the account's rows with no rate on their day, when that is why the balance is unknown. */
  unconvertedCurrencies: Schema.optionalKey(Schema.Array(Schema.String)),
  status: GoalAccountStatus,
});
export type GoalAccount = Wire<typeof GoalAccount>;

/**
 * What a goal marked done was spent on: its linked expenses, added up in the
 * goal's currency. The ids point at the latest one the caller may read; both are
 * null for another member's private rows.
 */
export const GoalPurchase = Schema.Struct({
  amount: Schema.Number,
  /** `YYYY-MM-DD` of the latest of them. */
  date: Schema.String,
  statementId: Schema.NullOr(Schema.String),
  receiptId: Schema.NullOr(Schema.String),
});
export type GoalPurchase = Wire<typeof GoalPurchase>;

/** `GET /goals/:id/purchase-candidates`: recent expenses close to the target amount. */
export const GoalPurchaseCandidates = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    date: Schema.String,
    name: Schema.String,
    /** What was paid, positive, in the row's own currency. */
    amount: Schema.Number,
    currency: Schema.String,
  }),
);
export type GoalPurchaseCandidates = Wire<typeof GoalPurchaseCandidates>;

/** One goal of `GET /goals` (and `?month=`). */
export const GoalWithProgress = Schema.Struct({
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  id: Schema.String,
  name: Schema.String,
  targetAmount: Schema.Number,
  currency: Schema.String,
  targetDate: Schema.NullOr(Schema.String),
  /** Null with `remaining` and `percent` when the followed account has no rate to `currency` (`no_rate`). */
  currentAmount: Schema.NullOr(Schema.Number),
  remaining: Schema.NullOr(Schema.Number),
  percent: Schema.NullOr(Schema.Number),
  isReached: Schema.Boolean,
  createdAt: Timestamp,
  cover: Schema.NullOr(GoalCover),
  /**
   * The account the goal follows; null when it counts its contributions, and
   * also for a caller that may not read accounts (an API key without `wallet.view`).
   */
  account: Schema.NullOr(GoalAccount),
  /** When someone marked the goal done; null while it is open. Never set by itself. */
  completedAt: Schema.NullOr(Timestamp),
  /** Only on a goal marked done with expenses linked to it. */
  purchase: Schema.optional(Schema.NullOr(GoalPurchase)),
  /** Only set when the list was asked for one month: what was put aside in it. */
  contributedInMonth: Schema.optional(Schema.NullOr(Schema.Number)),
});
export type GoalWithProgress = Wire<typeof GoalWithProgress>;

/** `GET /goals/:id` and `POST /goals/:id/contributions`: the goal with what was put aside. */
export const GoalDetail = Schema.Struct({
  ...GoalWithProgress.fields,
  contributions: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      amount: Schema.Number,
      contributionDate: Schema.String,
      note: Schema.NullOr(Schema.String),
      createdAt: Timestamp,
      /** Set when the movement is a linked transaction rather than typed in by hand. */
      transaction: Schema.NullOr(
        Schema.Struct({
          id: Schema.String,
          statementId: Schema.NullOr(Schema.String),
          receiptId: Schema.NullOr(Schema.String),
          counterpartyName: Schema.String,
        }),
      ),
    }),
  ),
});
export type GoalDetail = Wire<typeof GoalDetail>;

/**
 * `GET`/`PUT /transactions/:id/goal`: the goal a transaction counts toward and
 * what it moved there, in the goal's currency (negative for an expense).
 */
export const TransactionGoalLink = Schema.Struct({
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  goal: Schema.NullOr(
    Schema.Struct({ id: Schema.String, name: Schema.String, currency: Schema.String }),
  ),
  amount: Schema.NullOr(Schema.Number),
  /** The goal's cost line this transaction paid, if any. */
  itemId: Schema.NullOr(Schema.String),
});
export type TransactionGoalLink = Wire<typeof TransactionGoalLink>;

export const GoalList = Schema.Array(GoalWithProgress);
export type GoalList = Wire<typeof GoalList>;

/**
 * `GET /goals?month=`: the goals moved forward that month, with what they
 * received in it; their progress is as it stood when that month ended.
 */
export const MonthGoal = Schema.Struct({
  ...GoalWithProgress.fields,
  contributedInMonth: Schema.NullOr(Schema.Number),
});
export type MonthGoal = Wire<typeof MonthGoal>;

export const MonthGoalList = Schema.Array(MonthGoal);
export type MonthGoalList = Wire<typeof MonthGoalList>;

/** `GET /goals`: the whole list, or with `?month=` the goals moved forward that month. */
export const GoalListAnswer = Schema.Union([GoalList, MonthGoalList]);
export type GoalListAnswer = Wire<typeof GoalListAnswer>;

export const GoalFlowNodeKind = Schema.Literals([
  'goal',
  'budget',
  'category',
  'merchant',
  'other',
]);
export type GoalFlowNodeKind = Wire<typeof GoalFlowNodeKind>;

export const GoalFlowNode = Schema.Struct({
  /** `<kind>:<id>` — sankey links address nodes by name, so it must be unique. */
  id: Schema.String,
  kind: GoalFlowNodeKind,
  /** Empty on an `other` node: the rollup is labelled by the client. */
  name: Schema.String,
  /** Declared intent. Null below the budget level, where nothing was declared. */
  planned: Schema.NullOr(Schema.Number),
  /** Null when `incomplete` by a row with no rate. */
  actual: Schema.NullOr(Schema.Number),
  color: Schema.NullOr(Schema.String),
  /** Set on the rolled-up tail only: how many merchants it stands for. */
  mergedCount: Schema.optional(Schema.Number),
  /** True when spending (or a limit) in a currency with no rate leaves a figure unknown. */
  incomplete: Schema.optional(Schema.Boolean),
});
export type GoalFlowNode = Wire<typeof GoalFlowNode>;

export const GoalFlowLink = Schema.Struct({
  source: Schema.String,
  target: Schema.String,
  /** Null into a node with no figure. */
  value: Schema.NullOr(Schema.Number),
});
export type GoalFlowLink = Wire<typeof GoalFlowLink>;

export const GoalFlowBudget = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  periodType: BudgetPeriodType,
  /** The limit as the user typed it, in the budget's own currency. */
  limitAmount: Schema.Number,
  limitCurrency: Schema.String,
  /** That limit converted and scaled to one month, which is what the tree sums. */
  /** Null when the limit's currency has no rate. */
  plannedMonthly: Schema.NullOr(Schema.Number),
  /** Null when spending in a currency with no rate was left out, as on the budgets page. */
  actualMonthly: Schema.NullOr(Schema.Number),
  /** The budget's native window, so these figures reconcile with the budgets page. */
  nativePeriod: Schema.Struct({
    start: Schema.String,
    end: Schema.String,
    actual: Schema.NullOr(Schema.Number),
  }),
  percentUsed: Schema.NullOr(Schema.Number),
  category: Schema.NullOr(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      color: Schema.NullOr(Schema.String),
      icon: Schema.NullOr(Schema.String),
    }),
  ),
});
export type GoalFlowBudget = Wire<typeof GoalFlowBudget>;

/** `GET /goals/:id/flow`: plan against actual for one month, as a tree. */
export const GoalFlowResponse = Schema.Struct({
  goal: Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    targetAmount: Schema.Number,
    /** Null with `remaining` while the followed account has no rate to the goal's currency. */
    currentAmount: Schema.NullOr(Schema.Number),
    remaining: Schema.NullOr(Schema.Number),
    targetDate: Schema.NullOr(Schema.String),
  }),
  month: Schema.String,
  /** Workspace currency. Every amount below is already converted into it. */
  currency: Schema.String,
  /** The three totals are null while any budget's figure is unknown (see `missing`). */
  plannedTotal: Schema.NullOr(Schema.Number),
  actualTotal: Schema.NullOr(Schema.Number),
  /** Positive means overspending against the declared plan. */
  variance: Schema.NullOr(Schema.Number),
  /** Currencies with no rate, each with the first day a manual rate must cover. */
  missing: Schema.Array(MissingRate),
  nodes: Schema.Array(GoalFlowNode),
  links: Schema.Array(GoalFlowLink),
  budgets: Schema.Array(GoalFlowBudget),
  /** Spending the tree cannot place: cash entries carry no category. */
  excluded: Schema.Struct({
    /** Null while an entry's currency has no rate. */
    cashAmount: Schema.NullOr(Schema.Number),
    cashEntryCount: Schema.Number,
  }),
});
export type GoalFlowResponse = Wire<typeof GoalFlowResponse>;

export const GoalPlanStatus = Schema.Literals([
  'reached',
  'no_deadline',
  'on_track',
  'tight',
  'not_feasible',
  /** The target date has passed and the goal is not reached. */
  'overdue',
  /** A currency has no rate, so no figure of the plan can be told: see `missing`. */
  'unknown',
]);
export type GoalPlanStatus = Wire<typeof GoalPlanStatus>;

/**
 * Whether the goal makes its date, said only as far as the data supports it;
 * the goal notifications go by the same one. `restarted`: nothing came in over
 * the months the pace reads, and money has this month. `unknown`: too little
 * data, which is not the same as good news.
 */
export const GoalPaceVerdict = Schema.Literals([
  'behind',
  'stalled',
  'not_feasible',
  'overdue',
  'fine',
  'restarted',
  'unknown',
]);
export type GoalPaceVerdict = Wire<typeof GoalPaceVerdict>;

/** `GET /goals/:id/plan`: whether the goal is reachable, and on what terms. */
export const GoalPlanResponse = Schema.Struct({
  goalId: Schema.String,
  /** Workspace currency. Every amount below is converted into it. */
  currency: Schema.String,
  target: Schema.Struct({
    /** What the user declared the goal costs. */
    declared: Schema.NullOr(Schema.Number),
    /** What its cost lines add up to. Zero when nothing has been itemised. */
    /** Null while a cost line's currency has no rate. */
    estimated: Schema.NullOr(Schema.Number),
    /** Declared minus estimated: negative means the estimate has outgrown the goal. */
    unallocated: Schema.NullOr(Schema.Number),
  }),
  saved: Schema.NullOr(Schema.Number),
  remaining: Schema.NullOr(Schema.Number),
  /** Currencies with no rate, each with the day a manual rate must cover. While any is listed the money figures are null. */
  missing: Schema.Array(MissingRate),
  targetDate: Schema.NullOr(Schema.String),
  /** Months left including the current one. Zero when the date has passed. */
  monthsLeft: Schema.NullOr(Schema.Number),
  /** What must be set aside each of those months. Null without a target date. */
  requiredPerMonth: Schema.NullOr(Schema.Number),
  /** What is actually being set aside, averaged over the observed history. */
  pace: Schema.Struct({ perMonth: Schema.NullOr(Schema.Number), monthsObserved: Schema.Number }),
  /** When the goal arrives at the current pace; `month` null when nothing is contributed. */
  forecast: Schema.Struct({
    month: Schema.NullOr(Schema.String),
    monthsLate: Schema.NullOr(Schema.Number),
  }),
  /** Room in the monthly budget: what comes in, what is already committed. */
  capacity: Schema.Struct({
    income: Schema.NullOr(Schema.Number),
    committed: Schema.NullOr(Schema.Number),
    free: Schema.NullOr(Schema.Number),
  }),
  /** Required minus free. Positive is the shortfall to close. */
  gap: Schema.NullOr(Schema.Number),
  /** Whether the money could be found; `verdict` says whether it is being put aside. */
  status: GoalPlanStatus,
  verdict: GoalPaceVerdict,
});
export type GoalPlanResponse = Wire<typeof GoalPlanResponse>;

/** `GET /goals/covers/search`: openly licensed photos for a goal's cover. */
export const GoalCoverSearchPage = Schema.Struct({
  results: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      title: Schema.String,
      creator: Schema.NullOr(Schema.String),
      license: Schema.String,
      licenseUrl: Schema.NullOr(Schema.String),
      attribution: Schema.String,
      sourceUrl: Schema.NullOr(Schema.String),
    }),
  ),
  page: Schema.Number,
  hasMore: Schema.Boolean,
});
export type GoalCoverSearchPage = Wire<typeof GoalCoverSearchPage>;

/** `GET /goals/covers/presets`: the bundled cover ids the client can draw. */
export const GoalCoverPresets = Schema.Struct({ presets: Schema.Array(Schema.String) });
export type GoalCoverPresets = Wire<typeof GoalCoverPresets>;
