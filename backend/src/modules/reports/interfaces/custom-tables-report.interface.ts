export interface CustomTablesSummaryResponse {
  /** The currencies the counted rows are in: with more than one, nothing sums them. */
  currencies: string[];
  totals: {
    income: number | null;
    expense: number | null;
    net: number | null;
    rows: number;
  };
  timeseries: Array<{ date: string; income: number; expense: number }>;
  categories: Array<{ name: string; amount: number; rows: number }>;
  counterparties: Array<{ name: string; amount: number; rows: number }>;
  recent: Array<{
    id: string;
    tableId: string;
    tableName: string;
    rowNumber: number;
    amount: number;
    currency: string;
    category: string | null;
    counterparty: string | null;
    updatedAt: string;
  }>;
  tables: Array<{
    id: string;
    name: string;
    income: number | null;
    expense: number | null;
    net: number | null;
    rows: number;
  }>;
}

export interface CustomTablesReportRow {
  counterparty: string;
  source: 'manual';
  tableId: string;
  tableName: string;
  count: number;
  total: number;
  average: number;
  lastDate: string | null;
  currency: string | null;
}

export interface CustomTablesReportResponse {
  /** The currencies of both periods' rows: with more than one, nothing sums them. */
  currencies: string[];
  totals: {
    total: number | null;
    manualTotal: number | null;
    operations: number;
  };
  comparison: {
    totalDelta: number | null;
    totalPercentage: number | null;
    totalTrend: 'up' | 'down' | 'flat' | null;
    manualDelta: number | null;
    manualPercentage: number | null;
    manualTrend: 'up' | 'down' | 'flat' | null;
    operationsDelta: number;
    operationsPercentage: number;
    operationsTrend: 'up' | 'down' | 'flat';
  };
  timeseries: Array<{ date: string; amount: number }>;
  sourceSplit: { manual: number | null };
  aggregatedRows: CustomTablesReportRow[];
  tables: Array<{
    id: string;
    name: string;
    source: 'manual';
    total: number | null;
    rows: number;
  }>;
}

export interface CustomTablesReportDrillDownResponse {
  counterparty: string;
  items: Array<{
    rowId: string;
    tableId: string;
    tableName: string;
    source: 'manual';
    date: string | null;
    amount: number;
    category: string | null;
    currency: string | null;
  }>;
}

export interface AvailableCustomTable {
  id: string;
  name: string;
  source: 'manual';
  rowCount: number;
}
