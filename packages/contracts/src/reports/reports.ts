import * as Schema from 'effect/Schema';
import { MissingRate, Timestamp, type Wire } from '../common/wire';

/** `GET /reports/history`: generated report files. Never their server path. */
export const ReportHistoryList = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    templateId: Schema.String,
    templateName: Schema.String,
    dateFrom: Schema.String,
    dateTo: Schema.String,
    format: Schema.String,
    fileName: Schema.String,
    fileSize: Schema.Number,
    generatedAt: Timestamp,
  }),
);
export type ReportHistoryList = Wire<typeof ReportHistoryList>;

/** One row of `GET /reports/schedules`, and the answer of creating or pausing one. */
export const ReportScheduleItem = Schema.Struct({
  id: Schema.String,
  templateId: Schema.String,
  format: Schema.String,
  cadence: Schema.Literals(['daily', 'weekly', 'monthly']),
  recipients: Schema.Array(Schema.String),
  walletIds: Schema.Array(Schema.String),
  categoryIds: Schema.Array(Schema.String),
  groupBy: Schema.NullOr(Schema.String),
  locale: Schema.NullOr(Schema.String),
  isActive: Schema.Boolean,
  lastRunAt: Schema.NullOr(Timestamp),
  nextRunAt: Timestamp,
  /** The zone it is sent in: its creator's profile zone, UTC when they keep "Auto". */
  timeZone: Schema.String,
  lastError: Schema.NullOr(Schema.String),
  createdAt: Timestamp,
});
export type ReportScheduleItem = Wire<typeof ReportScheduleItem>;

/** `GET /reports/schedules`. */
export const ReportScheduleList = Schema.Array(ReportScheduleItem);
export type ReportScheduleList = Wire<typeof ReportScheduleList>;

const FlowLink = Schema.Struct({
  source: Schema.String,
  target: Schema.String,
  value: Schema.Number,
});

const Period = Schema.Struct({ from: Schema.String, to: Schema.String });

/** `GET /reports/cash-flow-map` (JSON; `format=csv` answers a file instead). */
export const CashFlowMap = Schema.Struct({
  currency: Schema.String,
  period: Period,
  previousPeriod: Schema.NullOr(Period),
  includeTransfers: Schema.Boolean,
  netRefunds: Schema.Boolean,
  /** Currencies left out of every figure for want of an exchange rate on their day. */
  missingRates: Schema.Array(Schema.String),
  /** The same, each with the earliest day a manual rate must cover. The totals are null while any. */
  missing: Schema.Array(MissingRate),
  availableCategories: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      parentId: Schema.NullOr(Schema.String),
    }),
  ),
  income: Schema.Struct({
    total: Schema.NullOr(Schema.Number),
    sources: Schema.Array(Schema.Struct({ name: Schema.String, amount: Schema.Number })),
  }),
  expense: Schema.Struct({
    total: Schema.NullOr(Schema.Number),
    categories: Schema.Array(
      Schema.Struct({
        id: Schema.String,
        name: Schema.String,
        /** Null when `incomplete`. */
        amount: Schema.NullOr(Schema.Number),
        previousAmount: Schema.NullOr(Schema.Number),
        /** True when it holds spending in a currency with no rate: there is no amount. */
        incomplete: Schema.optionalKey(Schema.Boolean),
        children: Schema.Array(
          Schema.Struct({
            id: Schema.String,
            name: Schema.String,
            amount: Schema.NullOr(Schema.Number),
            previousAmount: Schema.NullOr(Schema.Number),
            incomplete: Schema.optionalKey(Schema.Boolean),
          }),
        ),
      }),
    ),
  }),
  /** Null while any currency has no rate, as the totals. */
  transfers: Schema.NullOr(Schema.Number),
  net: Schema.NullOr(Schema.Number),
  previous: Schema.NullOr(
    Schema.Struct({
      income: Schema.NullOr(Schema.Number),
      expense: Schema.NullOr(Schema.Number),
      net: Schema.NullOr(Schema.Number),
    }),
  ),
  sankey: Schema.Struct({
    nodes: Schema.Array(
      Schema.Struct({
        id: Schema.String,
        name: Schema.String,
        kind: Schema.Literals([
          'source',
          'total',
          'balance',
          'category',
          'subcategory',
          'transfers',
          'saved',
        ]),
      }),
    ),
    links: Schema.Array(FlowLink),
  }),
  treemap: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      icon: Schema.NullOr(Schema.String),
      value: Schema.Number,
      children: Schema.Array(
        Schema.Struct({
          id: Schema.String,
          name: Schema.String,
          icon: Schema.NullOr(Schema.String),
          value: Schema.Number,
        }),
      ),
    }),
  ),
});
export type CashFlowMap = Wire<typeof CashFlowMap>;

/** `GET /reports/cash-flow-map`: the map, or with `?format=csv` its table as CSV text. */
export const CashFlowMapAnswer = Schema.Union([CashFlowMap, Schema.String]);
export type CashFlowMapAnswer = Wire<typeof CashFlowMapAnswer>;

/** `GET /reports/spend-flow`: money from the total through categories to merchants. */
export const SpendFlow = Schema.Struct({
  currency: Schema.String,
  type: Schema.Literals(['income', 'expense']),
  dateFrom: Schema.NullOr(Schema.String),
  dateTo: Schema.NullOr(Schema.String),
  /** Null while a row has no rate for its day (see `missing`): never the smaller sum. */
  total: Schema.NullOr(Schema.Number),
  /** What to fix for the total: each currency with the earliest day a manual rate must cover. */
  missing: Schema.Array(MissingRate),
  nodes: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      kind: Schema.Literals(['total', 'category', 'subcategory', 'merchant', 'tag', 'other']),
      name: Schema.NullOr(Schema.String),
      /** Null, with `share`, when `incomplete`; every share is null while the total is. */
      amount: Schema.NullOr(Schema.Number),
      share: Schema.NullOr(Schema.Number),
      color: Schema.NullOr(Schema.String),
      /** How many small merchants (or tags) an `other` node stands for. */
      mergedCount: Schema.optional(Schema.Number),
      /** True when it holds spending in a currency with no rate: there is no figure. */
      incomplete: Schema.optional(Schema.Boolean),
    }),
  ),
  /** `value` is null into an `incomplete` node. */
  links: Schema.Array(
    Schema.Struct({
      source: Schema.String,
      target: Schema.String,
      value: Schema.NullOr(Schema.Number),
    }),
  ),
});
export type SpendFlow = Wire<typeof SpendFlow>;

const ReportCell = Schema.Union([Schema.String, Schema.Number]);

/** `POST /reports/preview`: the first rows of a report, as it would print. */
export const ReportPreview = Schema.Struct({
  title: Schema.String,
  subtitle: Schema.String,
  sections: Schema.Array(
    Schema.Struct({
      title: Schema.optional(Schema.String),
      columns: Schema.Array(Schema.String),
      rows: Schema.Array(Schema.Array(ReportCell)),
      total: Schema.optional(Schema.Array(ReportCell)),
    }),
  ),
  /** Caveats about the figures, e.g. amounts left out for want of an exchange rate. */
  notes: Schema.optional(Schema.Array(Schema.String)),
  footer: Schema.optional(Schema.Array(Schema.Array(ReportCell))),
  /** More rows exist than the preview shows. */
  truncated: Schema.Boolean,
});
export type ReportPreview = Wire<typeof ReportPreview>;

const ReportTrend = Schema.Literals(['up', 'down', 'flat']);

/** `POST /reports/custom-tables/report`: money in the custom tables, by counterparty. */
export const CustomTablesReport = Schema.Struct({
  /** The currencies of both periods' rows: with more than one, nothing sums them. */
  currencies: Schema.Array(Schema.String),
  totals: Schema.Struct({
    total: Schema.NullOr(Schema.Number),
    manualTotal: Schema.NullOr(Schema.Number),
    operations: Schema.Number,
  }),
  comparison: Schema.Struct({
    totalDelta: Schema.NullOr(Schema.Number),
    totalPercentage: Schema.NullOr(Schema.Number),
    totalTrend: Schema.NullOr(ReportTrend),
    manualDelta: Schema.NullOr(Schema.Number),
    manualPercentage: Schema.NullOr(Schema.Number),
    manualTrend: Schema.NullOr(ReportTrend),
    operationsDelta: Schema.Number,
    operationsPercentage: Schema.Number,
    operationsTrend: ReportTrend,
  }),
  timeseries: Schema.Array(Schema.Struct({ date: Schema.String, amount: Schema.Number })),
  sourceSplit: Schema.Struct({ manual: Schema.NullOr(Schema.Number) }),
  aggregatedRows: Schema.Array(
    Schema.Struct({
      counterparty: Schema.String,
      source: Schema.Literal('manual'),
      tableId: Schema.String,
      tableName: Schema.String,
      count: Schema.Number,
      total: Schema.Number,
      average: Schema.Number,
      lastDate: Schema.NullOr(Schema.String),
      currency: Schema.NullOr(Schema.String),
    }),
  ),
  tables: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      source: Schema.Literal('manual'),
      total: Schema.NullOr(Schema.Number),
      rows: Schema.Number,
    }),
  ),
});
export type CustomTablesReport = Wire<typeof CustomTablesReport>;

/** `POST /reports/custom-tables/report/drill-down`: one counterparty's rows. */
export const CustomTablesReportDrillDown = Schema.Struct({
  counterparty: Schema.String,
  items: Schema.Array(
    Schema.Struct({
      rowId: Schema.String,
      tableId: Schema.String,
      tableName: Schema.String,
      source: Schema.Literal('manual'),
      date: Schema.NullOr(Schema.String),
      amount: Schema.Number,
      category: Schema.NullOr(Schema.String),
      currency: Schema.NullOr(Schema.String),
    }),
  ),
});
export type CustomTablesReportDrillDown = Wire<typeof CustomTablesReportDrillDown>;
