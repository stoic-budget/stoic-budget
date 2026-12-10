import * as Schema from 'effect/Schema';
import { MissingRate, Timestamp, type Wire } from '../common/wire';

const Flow = Schema.Literals(['income', 'expense']);

/** Money totals are null while a currency in the rows has no rate: see `missingRates`. */
const RatedSummaryTotals = Schema.Struct({
  income: Schema.NullOr(Schema.Number),
  expense: Schema.NullOr(Schema.Number),
  net: Schema.NullOr(Schema.Number),
  rows: Schema.Number,
});
const SummaryDay = Schema.Struct({
  date: Schema.String,
  income: Schema.Number,
  expense: Schema.Number,
});
const SummaryShare = Schema.Struct({
  name: Schema.String,
  amount: Schema.Number,
  rows: Schema.Number,
});

/** Null on a figure that holds a row with no rate. */
const RatedSummaryDay = Schema.Struct({
  date: Schema.String,
  income: Schema.NullOr(Schema.Number),
  expense: Schema.NullOr(Schema.Number),
});
const RatedSummaryShare = Schema.Struct({
  name: Schema.String,
  amount: Schema.NullOr(Schema.Number),
  rows: Schema.Number,
});

/** `GET /reports/statements/summary`: the last `days` of counted rows. */
export const StatementsSummary = Schema.Struct({
  /** The workspace's currency every amount is in; currencies with no rate are left out and named. */
  currency: Schema.String,
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  missingRates: Schema.Array(Schema.String),
  totals: RatedSummaryTotals,
  timeseries: Schema.Array(RatedSummaryDay),
  categories: Schema.Array(RatedSummaryShare),
  counterparties: Schema.Array(RatedSummaryShare),
  recent: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      /** Null when the row's currency has no rate. */
      amount: Schema.NullOr(Schema.Number),
      category: Schema.NullOr(Schema.String),
      counterparty: Schema.NullOr(Schema.String),
      updatedAt: Timestamp,
    }),
  ),
});
export type StatementsSummary = Wire<typeof StatementsSummary>;

/** `POST /reports/custom-tables/summary`: the same figures over custom table rows. */
export const CustomTablesSummary = Schema.Struct({
  /** The currencies of the counted rows: with more than one, nothing sums them. */
  currencies: Schema.Array(Schema.String),
  totals: RatedSummaryTotals,
  timeseries: Schema.Array(SummaryDay),
  categories: Schema.Array(SummaryShare),
  counterparties: Schema.Array(SummaryShare),
  recent: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      tableId: Schema.String,
      tableName: Schema.String,
      rowNumber: Schema.Number,
      amount: Schema.Number,
      currency: Schema.String,
      category: Schema.NullOr(Schema.String),
      counterparty: Schema.NullOr(Schema.String),
      updatedAt: Timestamp,
    }),
  ),
  tables: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      income: Schema.NullOr(Schema.Number),
      expense: Schema.NullOr(Schema.Number),
      net: Schema.NullOr(Schema.Number),
      rows: Schema.Number,
    }),
  ),
});
export type CustomTablesSummary = Wire<typeof CustomTablesSummary>;

/** `GET /reports/top-categories`. */
export const TopCategoriesReport = Schema.Struct({
  /** The workspace's currency every amount is in; currencies with no rate are left out and named. */
  currency: Schema.String,
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  missingRates: Schema.Array(Schema.String),
  period: Schema.Struct({ from: Schema.String, to: Schema.String }),
  totals: Schema.Struct({
    income: Schema.NullOr(Schema.Number),
    expense: Schema.NullOr(Schema.Number),
    net: Schema.NullOr(Schema.Number),
    transactions: Schema.Number,
  }),
  categories: Schema.Array(
    Schema.Struct({
      id: Schema.NullOr(Schema.String),
      name: Schema.String,
      /** Null when a row of this entry is in a currency with no rate: never a smaller sum. */
      amount: Schema.NullOr(Schema.Number),
      percentage: Schema.NullOr(Schema.Number),
      transactions: Schema.Number,
      type: Flow,
      color: Schema.optionalKey(Schema.NullOr(Schema.String)),
      icon: Schema.optionalKey(Schema.NullOr(Schema.String)),
    }),
  ),
  banks: Schema.Array(
    Schema.Struct({
      bankName: Schema.String,
      /** Null when a row of this entry is in a currency with no rate: never a smaller sum. */
      amount: Schema.NullOr(Schema.Number),
      percentage: Schema.NullOr(Schema.Number),
      statements: Schema.Number,
    }),
  ),
  counterparties: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      /** Null when a row of this entry is in a currency with no rate: never a smaller sum. */
      amount: Schema.NullOr(Schema.Number),
      percentage: Schema.NullOr(Schema.Number),
      transactions: Schema.Number,
      type: Flow,
    }),
  ),
});
export type TopCategoriesReport = Wire<typeof TopCategoriesReport>;

/** `GET /reports/spend-over-time`: income and spending per period. */
export const SpendOverTimeReport = Schema.Struct({
  groupBy: Schema.String,
  /** The workspace's currency every amount is in; currencies with no rate are left out and named. */
  currency: Schema.String,
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  missingRates: Schema.Array(Schema.String),
  dateFrom: Schema.String,
  dateTo: Schema.String,
  points: Schema.Array(
    Schema.Struct({
      period: Schema.String,
      label: Schema.String,
      income: Schema.Number,
      expense: Schema.Number,
      net: Schema.Number,
      count: Schema.Number,
    }),
  ),
  /** The money totals are null while a currency has no rate (see `missingRates`). */
  totals: Schema.Struct({
    income: Schema.NullOr(Schema.Number),
    expense: Schema.NullOr(Schema.Number),
    net: Schema.NullOr(Schema.Number),
    count: Schema.Number,
    avgPerPeriod: Schema.NullOr(Schema.Number),
  }),
});
export type SpendOverTimeReport = Wire<typeof SpendOverTimeReport>;

/** `GET /reports/daily`. */
export const DailyReport = Schema.Struct({
  date: Schema.String,
  /** The workspace's currency every amount is in; currencies with no rate are left out and named. */
  currency: Schema.String,
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  missingRates: Schema.Array(Schema.String),
  income: Schema.Struct({
    /** Null while a currency has no rate (see `missingRates`), as every money total here. */
    totalAmount: Schema.NullOr(Schema.Number),
    transactionCount: Schema.Number,
    topCounterparties: Schema.Array(
      Schema.Struct({ name: Schema.String, amount: Schema.Number, count: Schema.Number }),
    ),
  }),
  expense: Schema.Struct({
    totalAmount: Schema.NullOr(Schema.Number),
    transactionCount: Schema.Number,
    topCategories: Schema.Array(
      Schema.Struct({
        categoryId: Schema.String,
        categoryName: Schema.String,
        amount: Schema.Number,
        count: Schema.Number,
      }),
    ),
  }),
  summary: Schema.Struct({
    incomeTotal: Schema.NullOr(Schema.Number),
    expenseTotal: Schema.NullOr(Schema.Number),
    difference: Schema.NullOr(Schema.Number),
    balance: Schema.optionalKey(Schema.Number),
  }),
});
export type DailyReport = Wire<typeof DailyReport>;

const PeriodFigures = Schema.Struct({
  income: Schema.NullOr(Schema.Number),
  expense: Schema.NullOr(Schema.Number),
  difference: Schema.NullOr(Schema.Number),
});

const ReportSummary = Schema.Struct({
  totalIncome: Schema.NullOr(Schema.Number),
  totalExpense: Schema.NullOr(Schema.Number),
  difference: Schema.NullOr(Schema.Number),
  transactionCount: Schema.Number,
});

/** `GET /reports/monthly`: a month by day, category and counterparty, against the month before. */
export const MonthlyReport = Schema.Struct({
  month: Schema.String,
  year: Schema.Number,
  /** The workspace's currency every amount is in; currencies with no rate are left out and named. */
  currency: Schema.String,
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  missingRates: Schema.Array(Schema.String),
  dailyTrends: Schema.Array(
    Schema.Struct({ date: Schema.String, income: Schema.Number, expense: Schema.Number }),
  ),
  categoryDistribution: Schema.Array(
    Schema.Struct({
      categoryId: Schema.String,
      categoryName: Schema.String,
      amount: Schema.Number,
      percentage: Schema.Number,
      transactionCount: Schema.Number,
    }),
  ),
  counterpartyDistribution: Schema.Array(
    Schema.Struct({
      counterpartyName: Schema.String,
      amount: Schema.Number,
      percentage: Schema.Number,
      transactionCount: Schema.Number,
    }),
  ),
  comparison: Schema.Struct({
    currentPeriod: PeriodFigures,
    previousPeriod: PeriodFigures,
    change: Schema.Struct({
      incomeChange: Schema.NullOr(Schema.Number),
      expenseChange: Schema.NullOr(Schema.Number),
      differenceChange: Schema.NullOr(Schema.Number),
      incomeChangePercent: Schema.NullOr(Schema.Number),
      expenseChangePercent: Schema.NullOr(Schema.Number),
      differenceChangePercent: Schema.NullOr(Schema.Number),
    }),
  }),
  summary: ReportSummary,
});
export type MonthlyReport = Wire<typeof MonthlyReport>;

/** `POST /reports/custom`: a date range grouped by the field asked for. */
export const CustomReport = Schema.Struct({
  dateFrom: Schema.String,
  dateTo: Schema.String,
  groupBy: Schema.String,
  /** The workspace's currency every amount is in; currencies with no rate are left out and named. */
  currency: Schema.String,
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  missingRates: Schema.Array(Schema.String),
  groups: Schema.Array(
    Schema.Struct({
      key: Schema.String,
      label: Schema.String,
      /** Null when a row of the group is in a currency with no rate. */
      totalAmount: Schema.NullOr(Schema.Number),
      transactionCount: Schema.Number,
      transactions: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          date: Schema.String,
          counterparty: Schema.String,
          amount: Schema.NullOr(Schema.Number),
          category: Schema.optionalKey(Schema.String),
          branch: Schema.optionalKey(Schema.String),
          wallet: Schema.optionalKey(Schema.String),
        }),
      ),
    }),
  ),
  summary: ReportSummary,
});
export type CustomReport = Wire<typeof CustomReport>;

/** `GET /reports/latest`: the day of the newest counted row, null without any. */
export const LatestReportPeriod = Schema.Struct({
  date: Schema.NullOr(Schema.String),
  year: Schema.NullOr(Schema.Number),
  month: Schema.NullOr(Schema.Number),
});
export type LatestReportPeriod = Wire<typeof LatestReportPeriod>;

/** `DELETE /reports/schedules/:scheduleId`. */
export const ReportScheduleRemoved = Schema.Struct({ success: Schema.Literal(true) });
export type ReportScheduleRemoved = Wire<typeof ReportScheduleRemoved>;
