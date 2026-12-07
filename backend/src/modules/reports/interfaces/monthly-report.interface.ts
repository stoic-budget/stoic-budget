export interface DailyTrend {
  date: string;
  income: number;
  expense: number;
}

export interface CategoryDistribution {
  categoryId: string;
  categoryName: string;
  amount: number;
  percentage: number;
  transactionCount: number;
}

export interface CounterpartyDistribution {
  counterpartyName: string;
  amount: number;
  percentage: number;
  transactionCount: number;
}

/** Money figures are null while a currency has no rate (see `missingRates`): never a partial sum. */
export interface PeriodComparison {
  currentPeriod: {
    income: number | null;
    expense: number | null;
    difference: number | null;
  };
  previousPeriod: {
    income: number | null;
    expense: number | null;
    difference: number | null;
  };
  change: {
    incomeChange: number | null;
    expenseChange: number | null;
    differenceChange: number | null;
    incomeChangePercent: number | null;
    expenseChangePercent: number | null;
    differenceChangePercent: number | null;
  };
}

export interface MonthlyReport {
  /** The workspace's currency every amount is in, at each row's own day's rate. */
  currency: string;
  /** Currencies with no rate to it: their rows are left out, not counted one to one. */
  missingRates: string[];
  month: string;
  year: number;
  dailyTrends: DailyTrend[];
  categoryDistribution: CategoryDistribution[];
  counterpartyDistribution: CounterpartyDistribution[];
  comparison: PeriodComparison;
  summary: {
    totalIncome: number | null;
    totalExpense: number | null;
    difference: number | null;
    transactionCount: number;
  };
}
