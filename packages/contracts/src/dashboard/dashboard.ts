import * as Schema from 'effect/Schema';
import type { Wire } from '../common/wire';
import { MissingRate } from '../common/wire';

/** YYYY-MM. */
const Month = Schema.String;
/** YYYY-MM-DD. */
const Day = Schema.String;

export const DashboardRange = Schema.Literals(['7d', '30d', '90d', 'month']);
export type DashboardRange = Wire<typeof DashboardRange>;

export const DashboardFinancialSnapshot = Schema.Struct({
  /** Flow and bill figures are null while a currency they need has no rate (see the two lists below). */
  totalBalance: Schema.NullOr(Schema.Number),
  income30d: Schema.NullOr(Schema.Number),
  expense30d: Schema.NullOr(Schema.Number),
  /** Money that came back into spending categories (refunds), already taken off `expense30d`. */
  refunded30d: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  netFlow30d: Schema.NullOr(Schema.Number),
  totalPayable: Schema.NullOr(Schema.Number),
  totalOverdue: Schema.NullOr(Schema.Number),
  /** Null while one of its rows has no rate (named in `notCountedRates`). */
  unapprovedCash: Schema.NullOr(Schema.Number),
  currency: Schema.String,
  /** Currencies in the period's rows with no rate to `currency`: bills are null. */
  missingRates: Schema.Array(Schema.String),
  /** Currencies whose rows were left out of income and spending: those are null too. */
  notCountedRates: Schema.Array(Schema.String),
  /** What the flows lack, with the earliest day a manual rate must cover (as the cash-flow map). */
  missing: Schema.Array(MissingRate),
});
export type DashboardFinancialSnapshot = Wire<typeof DashboardFinancialSnapshot>;

export const DashboardActionItem = Schema.Struct({
  type: Schema.Literals([
    'statements_pending_submit',
    'statements_pending_review',
    'payments_overdue',
    'transactions_uncategorized',
    'receipts_pending_review',
  ]),
  count: Schema.Number,
  label: Schema.String,
  href: Schema.String,
});
export type DashboardActionItem = Wire<typeof DashboardActionItem>;

const DailyFlow = Schema.Struct({ date: Day, income: Schema.Number, expense: Schema.Number });

/** A null figure: the bucket holds a row with no exchange rate (see `notCountedRates`). */
export const DashboardCashFlowPoint = Schema.Struct({
  date: Day,
  income: Schema.NullOr(Schema.Number),
  expense: Schema.NullOr(Schema.Number),
  /** The part of `expense` a budget still had room for (within its limit), never more than it. */
  budgeted: Schema.NullOr(Schema.Number),
});
export type DashboardCashFlowPoint = Wire<typeof DashboardCashFlowPoint>;

export const DashboardTopMerchant = Schema.Struct({
  name: Schema.String,
  amount: Schema.Number,
  count: Schema.Number,
});
export type DashboardTopMerchant = Wire<typeof DashboardTopMerchant>;

export const DashboardTopCategory = Schema.Struct({
  id: Schema.NullOr(Schema.String),
  /** `null` means uncategorized — the client supplies the localized label. */
  name: Schema.NullOr(Schema.String),
  /** True only for the synthetic rollup of everything past the top categories. */
  isOther: Schema.optional(Schema.Boolean),
  /** Always a concrete color — falls back to a neutral swatch when unset. */
  color: Schema.String,
  icon: Schema.NullOr(Schema.String),
  amount: Schema.Number,
  /** Share of total spend for the period, 0-100. Always sums to 100 across the array. */
  percent: Schema.Number,
  count: Schema.Number,
});
export type DashboardTopCategory = Wire<typeof DashboardTopCategory>;

export const DashboardRecentTransaction = Schema.Struct({
  id: Schema.String,
  description: Schema.String,
  /** Signed: positive for income, negative for expense. */
  /** Signed, in `currency`; null while the row has no rate on its day. */
  amount: Schema.NullOr(Schema.Number),
  currency: Schema.String,
  date: Day,
  /**
   * The row's account name, else a known bank with the number's last four ("Kaspi •••• 4821"),
   * else the last four alone; null when nothing names one: the client names `origin` instead.
   */
  account: Schema.NullOr(Schema.String),
  /**
   * How the row got in: made in the app, a bank's text message, a receipt, a crypto wallet, a table,
   * the fee the app booked beside a transfer, a bank feed, a file.
   */
  origin: Schema.Literals(['manual', 'sms', 'receipt', 'crypto', 'table', 'fee', 'sync', 'file']),
  categoryId: Schema.NullOr(Schema.String),
  /** `null` means uncategorized — the client supplies the localized label. */
  categoryName: Schema.NullOr(Schema.String),
  /** Always a concrete color — falls back to a neutral swatch when unset. */
  categoryColor: Schema.String,
  categoryIcon: Schema.NullOr(Schema.String),
  /**
   * The document the transaction lives in, opened the way the Documents list
   * opens it; null for one entered by hand, which has no document to open.
   */
  href: Schema.NullOr(Schema.String),
});
export type DashboardRecentTransaction = Wire<typeof DashboardRecentTransaction>;

export const DashboardDataHealth = Schema.Struct({
  uncategorizedTransactions: Schema.Number,
  statementsWithErrors: Schema.Number,
  /** Rows waiting in Review (unconfirmed plus possible duplicates), by the queue's own rules. */
  statementsPendingReview: Schema.Number,
  /** Statements uploaded and not parsed yet. */
  statementsPendingSubmit: Schema.Number,
  /** Receipts Review still lists, by the queue's own rule. */
  receiptsPendingReview: Schema.Number,
  /** Income minus spending in the rows Review still asks about, in the workspace currency; null without a rate. */
  unapprovedCash: Schema.NullOr(Schema.Number),
  /** When the newest statement not in the trash was uploaded; null when none was. */
  lastUploadDate: Schema.NullOr(Schema.String),
  /**
   * Whether the workspace has anything the dashboard shows: a statement not in the trash, a
   * row, an account, a bill or invoice, a goal, a budget, an investment or metal holding, a
   * value on the balance sheet, a crypto wallet, a subscription the person added or kept, or a
   * receipt waiting in Review.
   * False only for a workspace with nothing in it, which gets the empty state instead of the
   * figures.
   */
  hasData: Schema.Boolean,
  parsingWarnings: Schema.Number,
});
export type DashboardDataHealth = Wire<typeof DashboardDataHealth>;

/** `GET /dashboard`. */
export const DashboardResponse = Schema.Struct({
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  snapshot: DashboardFinancialSnapshot,
  actions: Schema.Array(DashboardActionItem),
  cashFlow: Schema.Array(DashboardCashFlowPoint),
  topMerchants: Schema.Array(DashboardTopMerchant),
  topCategories: Schema.Array(DashboardTopCategory),
  recentTransactions: Schema.Array(DashboardRecentTransaction),
  role: Schema.Literals(['owner', 'admin', 'member', 'viewer', 'accountant']),
  range: DashboardRange,
  dataHealth: DashboardDataHealth,
  effectiveEndDate: Schema.optional(Schema.String),
  effectiveSince: Schema.optional(Schema.String),
});
export type DashboardResponse = Wire<typeof DashboardResponse>;

export const DashboardCashFlowRange = Schema.Literals(['12m', 'this_year', '5y', 'all']);
export type DashboardCashFlowRange = Wire<typeof DashboardCashFlowRange>;

/** A null figure: the month holds a row with no exchange rate (see `notCountedRates`). */
export const DashboardMonthlyCashFlowPoint = Schema.Struct({
  month: Month,
  income: Schema.NullOr(Schema.Number),
  expense: Schema.NullOr(Schema.Number),
  net: Schema.NullOr(Schema.Number),
});
export type DashboardMonthlyCashFlowPoint = Wire<typeof DashboardMonthlyCashFlowPoint>;

/** `GET /dashboard/cash-flow`: whole calendar months, empty months zero-filled. */
export const DashboardMonthlyCashFlowResponse = Schema.Struct({
  range: DashboardCashFlowRange,
  currency: Schema.String,
  /** Window bounds (YYYY-MM-DD); `null` for `all` when there are no transactions. */
  since: Schema.NullOr(Day),
  endDate: Schema.NullOr(Day),
  totals: Schema.Struct({
    income: Schema.NullOr(Schema.Number),
    expense: Schema.NullOr(Schema.Number),
    net: Schema.NullOr(Schema.Number),
  }),
  points: Schema.Array(DashboardMonthlyCashFlowPoint),
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  /** Currencies left out for want of their day's rate. */
  notCountedRates: Schema.Array(Schema.String),
});
export type DashboardMonthlyCashFlowResponse = Wire<typeof DashboardMonthlyCashFlowResponse>;

/** One counted row of a month, named for the cash-flow card's day tooltip. */
export const DashboardCashFlowEntry = Schema.Struct({
  date: Day,
  /** The merchant, else the document's file name; a dash for someone else's private row. */
  name: Schema.String,
  kind: Schema.Literals(['income', 'expense']),
  /** In the workspace currency, positive (a refund negative); null while it has no rate. */
  amount: Schema.NullOr(Schema.Number),
  /**
   * The part of `amount` a budget still had room for; 0 for income and unbudgeted spending, null
   * when a rate is missing to tell.
   */
  budgeted: Schema.NullOr(Schema.Number),
  /** Its document, or the bill it settled, as the recent transactions open it; null with neither. */
  href: Schema.NullOr(Schema.String),
});
export type DashboardCashFlowEntry = Wire<typeof DashboardCashFlowEntry>;

/**
 * `GET /dashboard/cash-flow/entries`: the rows behind the dashboard's daily cash flow, counted
 * the same way, biggest first within a day.
 */
export const DashboardCashFlowEntriesResponse = Schema.Struct({
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  entries: Schema.Array(DashboardCashFlowEntry),
});
export type DashboardCashFlowEntriesResponse = Wire<typeof DashboardCashFlowEntriesResponse>;

const NamedTotal = Schema.Struct({
  name: Schema.String,
  amount: Schema.Number,
  count: Schema.Number,
});

const CategoryTotal = Schema.Struct({
  name: Schema.String,
  color: Schema.NullOr(Schema.String),
  icon: Schema.NullOr(Schema.String),
  amount: Schema.Number,
  count: Schema.Number,
});

/** `GET /dashboard/trends`. */
export const DashboardTrendsResponse = Schema.Struct({
  /** Combined daily income/expense from all sources. */
  dailyTrend: Schema.Array(DailyFlow),
  /** Forecast from historical patterns (WMA + day-of-week seasonality). */
  forecast: Schema.Array(DailyFlow),
  /** Top expense categories. */
  categories: Schema.Array(CategoryTotal),
  /** Top income counterparties. */
  counterparties: Schema.Array(NamedTotal),
  sources: Schema.Struct({
    statements: Schema.Struct({
      /** Null while `notCountedRates` names a currency: never a partial sum. */
      income: Schema.NullOr(Schema.Number),
      expense: Schema.NullOr(Schema.Number),
      rows: Schema.Number,
    }),
  }),
  effectiveEndDate: Schema.optional(Schema.String),
  effectiveSince: Schema.optional(Schema.String),
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  /**
   * Currencies of rows without their day's rate. While any is named the totals are null and the
   * days and lists empty.
   */
  notCountedRates: Schema.Array(Schema.String),
});
export type DashboardTrendsResponse = Wire<typeof DashboardTrendsResponse>;

/** Where a projected outflow comes from. */
export const CommitmentSource = Schema.Literals(['payable', 'subscription']);
export type CommitmentSource = Wire<typeof CommitmentSource>;

/** A single known future outflow, already converted to the workspace currency. */
export const DashboardCommitmentItem = Schema.Struct({
  /** The day the money is expected to leave. Overdue payables are pulled to today. */
  date: Day,
  label: Schema.String,
  amount: Schema.Number,
  source: CommitmentSource,
  sourceId: Schema.String,
  /** True for payables whose due date has already passed and are still unpaid. */
  isOverdue: Schema.Boolean,
});
export type DashboardCommitmentItem = Wire<typeof DashboardCommitmentItem>;

/** One day of the projected runway. */
export const DashboardCommitmentDay = Schema.Struct({
  date: Day,
  outflow: Schema.Number,
  /** Opening balance minus every outflow up to and including this day. */
  balance: Schema.Number,
});
export type DashboardCommitmentDay = Wire<typeof DashboardCommitmentDay>;

/** `GET /dashboard/commitments`. */
export const DashboardCommitmentsResponse = Schema.Struct({
  currency: Schema.String,
  horizonDays: Schema.Number,
  /** All-time transaction balance at the start of the projection; null while an account has no rate. */
  openingBalance: Schema.NullOr(Schema.Number),
  /** Sum of every dated commitment inside the horizon; null while `missingRates` names a currency. */
  totalCommitted: Schema.NullOr(Schema.Number),
  /** Payables with no due date: real obligations, but not placeable on the curve. Null as above. */
  unscheduledCommitted: Schema.NullOr(Schema.Number),
  days: Schema.Array(DashboardCommitmentDay),
  items: Schema.Array(DashboardCommitmentItem),
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  /** Currencies with no rate: the totals and the curve are unknown, `items` lists what could be converted. */
  missingRates: Schema.optionalKey(Schema.Array(Schema.String)),
  lowestBalance: Schema.NullOr(Schema.Number),
  lowestBalanceDate: Schema.NullOr(Day),
  /** First day the projected balance goes negative, or null if it never does. */
  shortfallDate: Schema.NullOr(Day),
});
export type DashboardCommitmentsResponse = Wire<typeof DashboardCommitmentsResponse>;
