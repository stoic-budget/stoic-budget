import * as Schema from 'effect/Schema';
import {
  BooleanInput,
  DateOnlyInput,
  IsoDateString,
  NumericInput,
  PageInput,
  StringListInput,
} from '../common/requests';
import type { Wire } from '../common/wire';
import { InvoiceStatus } from '../invoices/invoices';
import { JournalEntrySource } from '../ledger/ledger';
import { ReviewInboxKind } from '../review/review-inbox';
import { NoteTargetInput } from './notes';
import { TaxReturnPeriodBody } from './tax';

/**
 * Query strings, decoded by `@SchemaQuery`. They reproduce what the
 * class-validator query DTOs accepted: every value arrives as a string (or an
 * array, for a repeated key), and an empty value counts as absent.
 */

const Uuid = Schema.String.check(Schema.isUUID());
const between = (min: number, max: number) =>
  NumericInput.check(Schema.isGreaterThanOrEqualTo(min), Schema.isLessThanOrEqualTo(max));
const wholeBetween = (min: number, max: number) =>
  NumericInput.check(
    Schema.isInt(),
    Schema.isGreaterThanOrEqualTo(min),
    Schema.isLessThanOrEqualTo(max),
  );
const AtLeastZero = NumericInput.check(Schema.isGreaterThanOrEqualTo(0));
const Year = wholeBetween(2000, 2100);
const Search = (maxLength: number) => Schema.String.check(Schema.isMaxLength(maxLength));
const ImageSearch = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100));

// Dashboard, net worth, forecast

const Month = Schema.String.check(
  Schema.isPattern(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'month must be YYYY-MM' }),
);

/** `GET /dashboard/cash-flow`. */
export const CashFlowQuery = Schema.Struct({
  range: Schema.optional(Schema.Literals(['12m', 'this_year', '5y', 'all'])),
  month: Schema.optional(Month),
});
export type CashFlowQuery = Wire<typeof CashFlowQuery>;

/** `GET /dashboard/cash-flow/entries`. */
export const CashFlowEntriesQuery = Schema.Struct({ month: Month });
export type CashFlowEntriesQuery = Wire<typeof CashFlowEntriesQuery>;

/** `GET /wallets/balance-days`. */
export const WalletBalanceDaysQuery = Schema.Struct({ month: Month });
export type WalletBalanceDaysQuery = Wire<typeof WalletBalanceDaysQuery>;

/** `GET /forecast`. */
export const ForecastQuery = Schema.Struct({
  days: Schema.optional(
    NumericInput.check(
      Schema.makeFilter<number>(value =>
        value === 30 || value === 90 || value === 365 ? undefined : 'days must be 30, 90 or 365',
      ),
    ),
  ),
  exclude: Schema.optional(StringListInput),
  incomeFactor: Schema.optional(between(0, 5)),
  expenseFactor: Schema.optional(between(0, 5)),
});
export type ForecastQuery = Wire<typeof ForecastQuery>;

/** `GET /subscriptions/charge-calendar`. */
export const ChargeCalendarQuery = Schema.Struct({
  months: Schema.optional(wholeBetween(1, 12)),
});
export type ChargeCalendarQuery = Wire<typeof ChargeCalendarQuery>;

/** `GET /subscriptions/charge-candidates`: rows to link as payments of this vendor. */
export const SubscriptionChargeCandidatesQuery = Schema.Struct({
  vendorName: Schema.optional(Schema.String.check(Schema.isMaxLength(255))),
  statementId: Schema.optional(Schema.String.check(Schema.isUUID())),
  /** Leaves out the rows refused as this subscription's payment. */
  subscriptionId: Schema.optional(Schema.String.check(Schema.isUUID())),
});
export type SubscriptionChargeCandidatesQuery = Wire<typeof SubscriptionChargeCandidatesQuery>;

/**
 * `GET /goals` narrows the list to goals moved forward in this month;
 * `GET /goals/:id/flow` reads this month (the current one when absent).
 */
export const GoalMonthQuery = Schema.Struct({ month: Schema.optional(Month) });
export type GoalMonthQuery = Wire<typeof GoalMonthQuery>;

/** `GET /balance/sheet` and `GET /balance/accounts`. */
export const BalanceQuery = Schema.Struct({
  date: Schema.optional(IsoDateString),
  locale: Schema.optional(Schema.Literals(['ru', 'en', 'kk'])),
});
export type BalanceQuery = Wire<typeof BalanceQuery>;

/** `GET /budgets`: spending is measured for the period this day falls in (today when absent). */
export const BudgetListQuery = Schema.Struct({ date: Schema.optional(IsoDateString) });
export type BudgetListQuery = Wire<typeof BudgetListQuery>;

/** `GET /budgets/left-to-spend`: the month by the workspace's own month rule; this one without. */
export const LeftToSpendQuery = Schema.Struct({ month: Schema.optional(Month) });
export type LeftToSpendQuery = Wire<typeof LeftToSpendQuery>;

/** `GET /balance/export`. */
export const ExportBalanceQuery = Schema.Struct({
  date: Schema.optional(IsoDateString),
  format: Schema.optional(Schema.Literals(['excel', 'pdf'])),
  locale: Schema.optional(Schema.Literals(['ru', 'en', 'kk'])),
});
export type ExportBalanceQuery = Wire<typeof ExportBalanceQuery>;

// Image search

/** `GET /goals/covers/search`. */
export const SearchCoversQuery = Schema.Struct({
  q: ImageSearch,
  page: Schema.optional(wholeBetween(1, 20)),
});
export type SearchCoversQuery = Wire<typeof SearchCoversQuery>;

/** `GET /workspaces/backgrounds/search`. */
export const SearchBackgroundsQuery = Schema.Struct({
  q: ImageSearch,
  page: Schema.optional(wholeBetween(1, 20)),
});
export type SearchBackgroundsQuery = Wire<typeof SearchBackgroundsQuery>;

// Tax

/** `GET /tax/datev/export` and its preview: a closed period. */
export const DatevPeriodQuery = Schema.Struct({ from: IsoDateString, to: IsoDateString });
export type DatevPeriodQuery = Wire<typeof DatevPeriodQuery>;

/** `GET /tax/returns/preview`: the period a return would cover, as filing takes it. */
export const TaxReturnPeriodQuery = TaxReturnPeriodBody;
export type TaxReturnPeriodQuery = Wire<typeof TaxReturnPeriodQuery>;

/** `GET /tax/returns/export`: the period plus the document format. */
export const TaxReturnExportQuery = Schema.Struct({
  periodStart: IsoDateString,
  periodEnd: IsoDateString,
  format: Schema.Literals(['pdf', 'xlsx', 'csv']),
}).check(
  Schema.makeFilter(period =>
    Date.parse(period.periodEnd) >= Date.parse(period.periodStart)
      ? undefined
      : 'periodEnd must not be before periodStart',
  ),
);
export type TaxReturnExportQuery = Wire<typeof TaxReturnExportQuery>;

/** `GET /tax/datev/mapping`. */
export const DatevMappingQuery = Schema.Struct({ year: Year });
export type DatevMappingQuery = Wire<typeof DatevMappingQuery>;

/** `GET /tax/year-report`. */
export const TaxYearReportQuery = Schema.Struct({ year: Year });
export type TaxYearReportQuery = Wire<typeof TaxYearReportQuery>;

/** `GET /tax/pack`. */
export const TaxPackQuery = Schema.Struct({
  from: IsoDateString,
  to: IsoDateString,
  scope: Schema.optional(Schema.Literals(['relevant', 'all'])),
});
export type TaxPackQuery = Wire<typeof TaxPackQuery>;

// Lists

/** `GET /payees`. */
export const PayeesQuery = Schema.Struct({
  search: Schema.optional(Search(200)),
  page: Schema.optional(PageInput),
  limit: Schema.optional(wholeBetween(1, 200)),
});
export type PayeesQuery = Wire<typeof PayeesQuery>;

/** `GET /receipts`. */
export const ReceiptsQuery = Schema.Struct({
  status: Schema.optional(
    Schema.Literals([
      'new',
      'parsed',
      'needs_review',
      'draft',
      'reviewed',
      'approved',
      'rejected',
      'failed',
    ]),
  ),
  source: Schema.optional(Schema.Literals(['upload', 'telegram', 'scan', 'imap'])),
  categoryId: Schema.optional(Uuid),
  /** The receipt behind a scan's statement. */
  statementId: Schema.optional(Uuid),
  page: Schema.optional(NumericInput.check(Schema.isGreaterThanOrEqualTo(1))),
  limit: Schema.optional(between(1, 100)),
});
export type ReceiptsQuery = Wire<typeof ReceiptsQuery>;

/** `GET /invoices` and `GET /credit-notes`. */
export const InvoicesQuery = Schema.Struct({
  page: Schema.optional(NumericInput.check(Schema.isGreaterThanOrEqualTo(1))),
  limit: Schema.optional(between(1, 100)),
  search: Schema.optional(Schema.String),
  status: Schema.optional(InvoiceStatus),
  clientId: Schema.optional(Uuid),
});
export type InvoicesQuery = Wire<typeof InvoicesQuery>;

/** `GET /review-inbox`. */
export const ReviewInboxQuery = Schema.Struct({
  kind: Schema.optional(ReviewInboxKind),
  /**
   * `me` keeps someone else's rows out of the queue: mine plus everything the
   * household has not handed to anyone. Anything else is the whole workspace.
   * Receipts and detected subscriptions belong to no one, so they ignore it.
   */
  reviewer: Schema.optional(Schema.Literals(['me', 'anyone'])),
  /**
   * Rows with no category, confirmed or not, instead of the unconfirmed ones
   * (`kind=transaction` only): where the dashboard's "categorised" step links.
   */
  uncategorized: Schema.optional(BooleanInput),
  /**
   * Both bounds are inclusive calendar dates; together they make a "vacation mode" selection.
   * They limit the tab counts too, and a receipt is dated by when it came in.
   */
  from: Schema.optional(IsoDateString),
  to: Schema.optional(IsoDateString),
  page: Schema.optional(PageInput),
  limit: Schema.optional(wholeBetween(1, 200)),
});
export type ReviewInboxQuery = Wire<typeof ReviewInboxQuery>;

/** `GET /notes`: the notes on one record. */
export const NotesQuery = NoteTargetInput;
export type NotesQuery = Wire<typeof NotesQuery>;

/** `GET /statements`. */
export const StatementsQuery = Schema.Struct({
  page: Schema.optional(PageInput),
  limit: Schema.optional(PageInput),
  search: Schema.optional(Schema.String),
  type: Schema.optional(Schema.String),
  statuses: Schema.optional(StringListInput),
  from: Schema.optional(StringListInput),
  to: Schema.optional(StringListInput),
  keywords: Schema.optional(Schema.String),
  amountMin: Schema.optional(AtLeastZero),
  amountMax: Schema.optional(AtLeastZero),
  approved: Schema.optional(BooleanInput),
  billable: Schema.optional(BooleanInput),
  groupBy: Schema.optional(Schema.Literals(['date', 'status', 'type', 'bank', 'user', 'amount'])),
  has: Schema.optional(StringListInput),
  currencies: Schema.optional(StringListInput),
  exported: Schema.optional(BooleanInput),
  paid: Schema.optional(BooleanInput),
  datePreset: Schema.optional(Schema.Literals(['thisMonth', 'lastMonth', 'yearToDate'])),
  dateMode: Schema.optional(Schema.Literals(['on', 'after', 'before'])),
  dateFrom: Schema.optional(IsoDateString),
  dateTo: Schema.optional(IsoDateString),
  /** A category with its subcategories, or `uncategorized`. */
  categoryId: Schema.optional(Schema.String),
  /** A merchant as the analytics charts key it (vendor or counterparty, lower-cased). */
  merchant: Schema.optional(Schema.String),
  /** With `categoryId` or `merchant`: only their transactions dated in this window count. */
  transactionsFrom: Schema.optional(DateOnlyInput),
  transactionsTo: Schema.optional(DateOnlyInput),
});
export type StatementsQuery = Wire<typeof StatementsQuery>;

// Ledger

const AllowStale = { allowStale: Schema.optional(BooleanInput) };

/** `GET /ledger/entries`. */
export const JournalEntriesQuery = Schema.Struct({
  page: Schema.optional(PageInput),
  limit: Schema.optional(wholeBetween(1, 100)),
  status: Schema.optional(Schema.Literals(['draft', 'posted', 'reversed'])),
  source: Schema.optional(JournalEntrySource),
  dateFrom: Schema.optional(DateOnlyInput),
  dateTo: Schema.optional(DateOnlyInput),
  accountId: Schema.optional(Uuid),
});
export type JournalEntriesQuery = Wire<typeof JournalEntriesQuery>;

/** Ledger reports over a period: the income statement, the cash flow. */
export const LedgerPeriodQuery = Schema.Struct({
  ...AllowStale,
  dateFrom: Schema.optional(DateOnlyInput),
  dateTo: Schema.optional(DateOnlyInput),
});
export type LedgerPeriodQuery = Wire<typeof LedgerPeriodQuery>;

/** Ledger reports at a date: the trial balance, the balance sheet. */
export const LedgerDateQuery = Schema.Struct({
  ...AllowStale,
  date: Schema.optional(DateOnlyInput),
});
export type LedgerDateQuery = Wire<typeof LedgerDateQuery>;

/** `GET /ledger/accounts/:id/ledger`. */
export const AccountLedgerQuery = Schema.Struct({
  ...LedgerPeriodQuery.fields,
  page: Schema.optional(PageInput),
  limit: Schema.optional(wholeBetween(1, 500)),
});
export type AccountLedgerQuery = Wire<typeof AccountLedgerQuery>;

// Reports

/** The filters every statement-based report shares. */
export const ReportFiltersQuery = Schema.Struct({
  dateFrom: Schema.optional(IsoDateString),
  dateTo: Schema.optional(IsoDateString),
  type: Schema.optional(Schema.Literals(['income', 'expense', 'all'])),
  statuses: Schema.optional(Schema.String),
  keywords: Schema.optional(Schema.String),
  amountMin: Schema.optional(AtLeastZero),
  amountMax: Schema.optional(AtLeastZero),
  currencies: Schema.optional(Schema.String),
  approved: Schema.optional(BooleanInput),
  billable: Schema.optional(BooleanInput),
  exported: Schema.optional(BooleanInput),
  paid: Schema.optional(BooleanInput),
  bankName: Schema.optional(Schema.String),
  counterparties: Schema.optional(Schema.String),
  owner: Schema.optional(Schema.String),
});
export type ReportFiltersQuery = Wire<typeof ReportFiltersQuery>;

/** `GET /reports/top-categories`. */
export const TopCategoriesQuery = Schema.Struct({
  ...ReportFiltersQuery.fields,
  limit: Schema.optional(wholeBetween(1, 100)),
  has: Schema.optional(Schema.String),
  groupBy: Schema.optional(Schema.String),
});
export type TopCategoriesQuery = Wire<typeof TopCategoriesQuery>;

/** `GET /reports/spend-over-time`. */
export const SpendOverTimeQuery = Schema.Struct({
  ...ReportFiltersQuery.fields,
  groupBy: Schema.optional(Schema.Literals(['day', 'week', 'month', 'quarter', 'year'])),
});
export type SpendOverTimeQuery = Wire<typeof SpendOverTimeQuery>;

/** `GET /reports/cash-flow-map`. */
export const CashFlowMapQuery = Schema.Struct({
  dateFrom: Schema.optional(IsoDateString),
  dateTo: Schema.optional(IsoDateString),
  compare: Schema.optional(BooleanInput),
  /** The earlier window `compare` holds the period against: just before it, or a year back. */
  compareTo: Schema.optional(Schema.Literals(['previous', 'year'])),
  includeTransfers: Schema.optional(BooleanInput),
  /** Money back into an expense category lowers that category instead of counting as income. */
  netRefunds: Schema.optional(BooleanInput),
  categories: Schema.optional(StringListInput),
  format: Schema.optional(Schema.Literals(['json', 'csv'])),
  owner: Schema.optional(Schema.String),
});
export type CashFlowMapQuery = Wire<typeof CashFlowMapQuery>;

/** `GET /reports/spend-flow`. */
export const SpendFlowQuery = Schema.Struct({
  dateFrom: Schema.optional(IsoDateString),
  dateTo: Schema.optional(IsoDateString),
  type: Schema.optional(Schema.Literals(['income', 'expense'])),
  groupBy: Schema.optional(
    Schema.Literals(['category-merchant', 'category-subcategory', 'merchant', 'tag']),
  ),
  statuses: Schema.optional(Schema.String),
  bankNames: Schema.optional(Schema.String),
  documentType: Schema.optional(Schema.String),
  userIds: Schema.optional(Schema.String),
  merchantsPerCategory: Schema.optional(wholeBetween(1, 10)),
  owner: Schema.optional(Schema.String),
});
export type SpendFlowQuery = Wire<typeof SpendFlowQuery>;

/** `/view-preferences/:scope`: the pages that remember how they were left. */
export const ViewScopeParams = Schema.Struct({
  scope: Schema.Literals([
    'transactions',
    'review',
    'reports',
    'dashboard',
    'onboarding',
    'rules',
    'forecast',
  ]),
});
export type ViewScopeParams = Wire<typeof ViewScopeParams>;

/** `GET /exchange-rates`: a pair, on a day or today. */
export const ExchangeRateQuery = Schema.Struct({
  from: Schema.String.check(Schema.isBetweenLength(3, 10)),
  to: Schema.String.check(Schema.isBetweenLength(3, 10)),
  date: Schema.optional(IsoDateString),
});
export type ExchangeRateQuery = Wire<typeof ExchangeRateQuery>;

/** `GET /transactions/overview`: the period of the All transactions page, in one currency. */
export const TransactionsOverviewQuery = Schema.Struct({
  dateFrom: Schema.optional(DateOnlyInput),
  dateTo: Schema.optional(DateOnlyInput),
  convertTo: Schema.optional(Schema.String),
  owner: Schema.optional(Schema.String),
});
export type TransactionsOverviewQuery = Wire<typeof TransactionsOverviewQuery>;
