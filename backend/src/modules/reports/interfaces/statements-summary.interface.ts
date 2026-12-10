export interface StatementsSummaryResponse {
  /** The workspace's currency every amount is in, at each row's own day's rate. */
  currency: string;
  /** Currencies with no rate to it: their rows are left out, not counted one to one. */
  missingRates: string[];
  totals: {
    income: number | null;
    expense: number | null;
    net: number | null;
    rows: number;
  };
  /** Null on a figure that holds a row with no rate. */
  timeseries: Array<{ date: string; income: number | null; expense: number | null }>;
  categories: Array<{ name: string; amount: number | null; rows: number }>;
  counterparties: Array<{ name: string; amount: number | null; rows: number }>;
  recent: Array<{
    id: string;
    amount: number | null;
    category: string | null;
    counterparty: string | null;
    updatedAt: string;
  }>;
}
