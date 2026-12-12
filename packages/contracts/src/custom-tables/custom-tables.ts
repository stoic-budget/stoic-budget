import * as Schema from 'effect/Schema';
import * as Struct from 'effect/Struct';
import { MissingRate, Timestamp, type Wire } from '../common/wire';

export const CustomTableColumnType = Schema.Literals([
  'text',
  'number',
  'date',
  'boolean',
  'select',
  'multi_select',
  'currency',
  'formula',
  'relation',
  'ai',
]);
export type CustomTableColumnType = Wire<typeof CustomTableColumnType>;

/** A column; `config` is per type (options, currency, expression, target table, prompt). */
export const CustomTableColumnItem = Schema.Struct({
  id: Schema.String,
  key: Schema.String,
  title: Schema.String,
  type: CustomTableColumnType,
  position: Schema.Number,
  isRequired: Schema.Boolean,
  isUnique: Schema.Boolean,
  config: Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown)),
});
export type CustomTableColumnItem = Wire<typeof CustomTableColumnItem>;

const TableCategory = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  color: Schema.NullOr(Schema.String),
  icon: Schema.NullOr(Schema.String),
});

/** A table without its columns, as the list shows it. */
export const CustomTableItem = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  description: Schema.NullOr(Schema.String),
  source: Schema.Literal('manual'),
  categoryId: Schema.NullOr(Schema.String),
  category: Schema.NullOr(TableCategory),
  /** The page's own layout state (widths, aggregates, saved views). */
  viewSettings: Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown)),
  /** Set when the table was filled from app data and can be refreshed. */
  sourceBinding: Schema.NullOr(
    Schema.Struct({
      kind: Schema.String,
      filters: Schema.Record(Schema.String, Schema.Unknown),
      syncedAt: Schema.NullOr(Schema.String),
    }),
  ),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type CustomTableItem = Wire<typeof CustomTableItem>;

/** `POST /custom-tables`: the new table, its category not loaded. */
export const CreatedCustomTable = CustomTableItem.mapFields(Struct.omit(['category']));
export type CreatedCustomTable = Wire<typeof CreatedCustomTable>;

/** `GET /custom-tables`. */
export const CustomTableList = Schema.Struct({ items: Schema.Array(CustomTableItem) });
export type CustomTableList = Wire<typeof CustomTableList>;

/** `GET /custom-tables/:id`: the table with its columns, in position order. */
export const CustomTableDetail = Schema.Struct({
  ...CustomTableItem.fields,
  columns: Schema.Array(CustomTableColumnItem),
});
export type CustomTableDetail = Wire<typeof CustomTableDetail>;

/** A row; cell values are keyed by column key and typed by the column. */
export const CustomTableRowItem = Schema.Struct({
  id: Schema.String,
  rowNumber: Schema.Number,
  data: Schema.Record(Schema.String, Schema.Unknown),
  styles: Schema.optional(Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown))),
  /** Labels of linked rows, resolved by the server for relation columns. */
  relationLabels: Schema.optional(Schema.Record(Schema.String, Schema.String)),
  sourceKey: Schema.NullOr(Schema.String),
});
export type CustomTableRowItem = Wire<typeof CustomTableRowItem>;

/** `GET /custom-tables/:id/rows`. */
export const CustomTableRowPage = Schema.Struct({
  items: Schema.Array(CustomTableRowItem),
  meta: Schema.Struct({ total: Schema.Number }),
});
export type CustomTableRowPage = Wire<typeof CustomTableRowPage>;

export const CustomTableAggregate = Schema.Struct({
  col: Schema.String,
  fn: Schema.Literals(['sum', 'avg', 'min', 'max', 'count']),
  /** Sums of decimal cells come back as strings, counts as numbers. */
  value: Schema.NullOr(Schema.Union([Schema.String, Schema.Number])),
  /** The rows in scope are in several currencies, so a money total is no one figure (#648). */
  mixedCurrencies: Schema.optionalKey(Schema.Boolean),
  /** The one currency the rows in scope share, when the table keeps a currency per row (#648). */
  currency: Schema.optionalKey(Schema.String),
  /** Rows in several currencies, each converted to `currency` at today's rate before adding (#648). */
  convertedAtTodayRate: Schema.optionalKey(Schema.Boolean),
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  /** Currencies with no rate today, left out of the converted total (#648). */
  missingRates: Schema.optionalKey(Schema.Array(Schema.String)),
});
export type CustomTableAggregate = Wire<typeof CustomTableAggregate>;

/** `GET /custom-tables/:id/aggregates`. */
export const CustomTableAggregates = Schema.Struct({
  items: Schema.Array(CustomTableAggregate),
  meta: Schema.Struct({ total: Schema.Number }),
});
export type CustomTableAggregates = Wire<typeof CustomTableAggregates>;

/** `GET /custom-tables/:id/money-total`: the first money column over every row, in the workspace currency. */
export const CustomTableMoneyTotal = Schema.Struct({
  column: Schema.NullOr(Schema.String),
  currency: Schema.String,
  total: Schema.NullOr(Schema.Number),
  /** Currencies left out of the total for want of a rate. */
  missingRates: Schema.Array(Schema.String),
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  /** Formula columns whose cells add money of several currencies up, at today's rate (#648). */
  convertedColumns: Schema.optionalKey(Schema.Array(Schema.String)),
  /** The currency those cells are in: the one the last recalc converted them into. */
  convertedCurrency: Schema.optionalKey(Schema.String),
  /** The day of the rate those cells were converted at (`YYYY-MM-DD`). */
  convertedDate: Schema.optionalKey(Schema.String),
});
export type CustomTableMoneyTotal = Wire<typeof CustomTableMoneyTotal>;

/** `GET /custom-tables/:id/groups`. */
export const CustomTableGroups = Schema.Struct({
  items: Schema.Array(
    Schema.Struct({
      key: Schema.NullOr(Schema.String),
      count: Schema.Number,
      aggregates: Schema.Array(CustomTableAggregate),
    }),
  ),
  meta: Schema.Struct({ groupCount: Schema.Number }),
});
export type CustomTableGroups = Wire<typeof CustomTableGroups>;

/** `GET /custom-tables/:id/summaries`: the table's formula cards, evaluated. */
export const CustomTableSummaries = Schema.Struct({
  items: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      title: Schema.String,
      expression: Schema.String,
      resultType: Schema.Literals(['number', 'boolean', 'text', 'date']),
      value: Schema.NullOr(Schema.Union([Schema.String, Schema.Number, Schema.Boolean])),
      error: Schema.NullOr(Schema.String),
      /** A number over money in several currencies: in this currency, converted at today's rate (#648). */
      currency: Schema.optionalKey(Schema.String),
      convertedAtTodayRate: Schema.optionalKey(Schema.Boolean),
      missing: Schema.optionalKey(Schema.Array(MissingRate)),
      /** A total over money that is unknown: the currencies with no rate today. */
      missingRates: Schema.optionalKey(Schema.Array(Schema.String)),
    }),
  ),
  missing: Schema.optionalKey(Schema.Array(MissingRate)),
  /** Currencies with no rate today, left out of the converted figures (#648). */
  missingRates: Schema.optionalKey(Schema.Array(Schema.String)),
});
export type CustomTableSummaries = Wire<typeof CustomTableSummaries>;

/** `GET /public/custom-tables/:token`: public, so only names and columns. */
export const SharedTableView = Schema.Struct({
  table: Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    description: Schema.NullOr(Schema.String),
  }),
  columns: Schema.Array(
    Schema.Struct({
      key: Schema.String,
      title: Schema.String,
      type: Schema.String,
      position: Schema.Number,
    }),
  ),
});
export type SharedTableView = Wire<typeof SharedTableView>;

/** `GET /public/custom-tables/:token/rows`. */
export const SharedTableRows = Schema.Struct({
  items: Schema.Array(
    Schema.Struct({
      rowNumber: Schema.Number,
      data: Schema.Record(Schema.String, Schema.Unknown),
    }),
  ),
  meta: Schema.Struct({ total: Schema.Number }),
});
export type SharedTableRows = Wire<typeof SharedTableRows>;

/** `GET /reports/custom-tables/available`: tables a report can be built from. */
export const AvailableCustomTables = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    source: Schema.Literal('manual'),
    rowCount: Schema.Number,
  }),
);
export type AvailableCustomTables = Wire<typeof AvailableCustomTables>;

const CellValue = Schema.NullOr(Schema.Union([Schema.String, Schema.Number, Schema.Boolean]));

/** `POST /custom-tables/source-preview`: how many rows a source gives, and a sample. */
export const SourcePreview = Schema.Struct({
  count: Schema.Number,
  columns: Schema.Array(
    Schema.Struct({ field: Schema.String, title: Schema.String, type: CustomTableColumnType }),
  ),
  rows: Schema.Array(Schema.Record(Schema.String, CellValue)),
  /** Currency codes across every matching row, for the currency filter's options. */
  currencies: Schema.Array(Schema.String),
});
export type SourcePreview = Wire<typeof SourcePreview>;

/** `POST /custom-tables/:id/formula-preview`: whether a formula parses, and its value on a row. */
export const FormulaPreview = Schema.Struct({
  valid: Schema.Boolean,
  error: Schema.NullOr(Schema.String),
  expression: Schema.String,
  resultType: Schema.NullOr(Schema.Literals(['number', 'boolean', 'text', 'date'])),
  sample: CellValue,
});
export type FormulaPreview = Wire<typeof FormulaPreview>;

/** `POST /custom-tables/from-source`. */
export const CreatedFromSource = Schema.Struct({
  tableId: Schema.String,
  columnsCreated: Schema.Number,
  rowsCreated: Schema.Number,
});
export type CreatedFromSource = Wire<typeof CreatedFromSource>;

/** `POST /custom-tables/:id/refresh-from-source`. */
export const RefreshedFromSource = Schema.Struct({
  tableId: Schema.String,
  inserted: Schema.Number,
  updated: Schema.Number,
  unchanged: Schema.Number,
  total: Schema.Number,
  syncedAt: Schema.String,
});
export type RefreshedFromSource = Wire<typeof RefreshedFromSource>;

/** One app change a restore could not undo, by the app's error code. */
export const RestoreFailure = Schema.Struct({
  sourceKey: Schema.String,
  field: Schema.String,
  code: Schema.String,
});
export type RestoreFailure = Wire<typeof RestoreFailure>;

/**
 * `POST /custom-tables/:id/restore-default`: app changes made from the table
 * that were undone, left alone because the record changed in the app since,
 * or refused; then the rebuilt table's row count.
 */
export const RestoredTableDefault = Schema.Struct({
  tableId: Schema.String,
  reverted: Schema.Number,
  skippedChanged: Schema.Number,
  failed: Schema.Array(RestoreFailure),
  rows: Schema.Number,
});
export type RestoredTableDefault = Wire<typeof RestoredTableDefault>;

/** `POST /custom-tables/:id/convert-to-statement`. */
export const ConvertedToStatement = Schema.Struct({
  statementId: Schema.String,
  importedRows: Schema.Number,
  skippedRows: Schema.Number,
  warnings: Schema.Array(Schema.String),
});
export type ConvertedToStatement = Wire<typeof ConvertedToStatement>;

/** `POST /custom-tables/:id/rows/batch`: the rows as created. */
export const CustomTableRowBatch = Schema.Struct({
  ok: Schema.Boolean,
  created: Schema.Number,
  rows: Schema.Array(CustomTableRowItem),
});
export type CustomTableRowBatch = Wire<typeof CustomTableRowBatch>;
