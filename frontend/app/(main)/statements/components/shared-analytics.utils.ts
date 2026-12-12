export type ComparisonTrend = 'up' | 'down' | 'flat';
export type SourceType = 'statement' | 'receipt';
export type SourceChannel = 'bank' | 'receipt' | 'crypto' | 'manual';
export type AggregateSortKey = 'amount' | 'average' | 'operations';
export type AnalyticsFromOption = {
  id: string;
  label: string;
  description?: string | null;
  bankName?: string | null;
};

type AggregateRow = {
  count: number;
  total: number;
  average: number;
};

type ResolveSourceChannelInput = {
  sourceType: SourceType;
  fileType?: string | null;
  /** Wallet-synced rows carry no statement and must not read as a bank export. */
  isCrypto?: boolean;
};

type ResolveAmountFlowInput<TExpenseFlowType extends string> = {
  sourceType: SourceType;
  debit?: number | string | null;
  credit?: number | string | null;
  amount?: number | string | null;
  transactionType?: 'income' | 'expense' | 'transfer' | 'unknown' | null;
  expenseFlowType: TExpenseFlowType;
  receiptUsesTransactionType?: boolean;
  /** Money back on an expense category: it takes spending off, as the reports count it. */
  refund?: boolean;
};

const RECEIPT_FILE_TYPES = new Set(['pdf', 'image', 'jpg', 'jpeg', 'png', 'csv', 'xlsx']);

export const parseAmount = (value?: number | string | null): number => {
  if (value === null || value === undefined || value === '') {
    return 0;
  }
  const parsed = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(parsed)) {
    return 0;
  }
  return Math.abs(parsed);
};

export const resolveSourceChannel = (input: ResolveSourceChannelInput): SourceChannel => {
  if (input.isCrypto) {
    return 'crypto';
  }
  if (input.sourceType === 'receipt') {
    return 'receipt';
  }
  const normalizedType = String(input.fileType || '').toLowerCase();
  if (RECEIPT_FILE_TYPES.has(normalizedType)) {
    return 'receipt';
  }
  return 'bank';
};

export const sortAggregateRows = <TRow extends AggregateRow>(
  rows: TRow[],
  key: AggregateSortKey,
): TRow[] => {
  return [...rows].sort((a, b) => {
    if (key === 'average') {
      return b.average - a.average;
    }
    if (key === 'operations') {
      return b.count - a.count;
    }
    return b.total - a.total;
  });
};

export const buildPreviousPeriodRange = (
  currentStart: Date,
  currentEnd: Date,
): { start: Date; end: Date } | null => {
  if (Number.isNaN(currentStart.getTime()) || Number.isNaN(currentEnd.getTime())) {
    return null;
  }
  const startTime = currentStart.getTime();
  const endTime = currentEnd.getTime();
  if (endTime < startTime) {
    return null;
  }

  const dayMs = 24 * 60 * 60 * 1000;
  const periodDays = Math.floor((endTime - startTime) / dayMs) + 1;
  const previousEnd = new Date(startTime - dayMs);
  const previousStart = new Date(previousEnd.getTime() - dayMs * (periodDays - 1));

  return {
    start: previousStart,
    end: previousEnd,
  };
};

export const getComparisonDelta = (
  current: number,
  previous: number,
): { delta: number; percentage: number; trend: ComparisonTrend } => {
  const delta = current - previous;
  const trend: ComparisonTrend = delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat';

  if (previous === 0) {
    return {
      delta,
      percentage: current === 0 ? 0 : 100,
      trend,
    };
  }

  return {
    delta,
    // Against the size of the earlier period: a negative base (only refunds) does not flip the sign.
    percentage: Number(((delta / Math.abs(previous)) * 100).toFixed(1)),
    trend,
  };
};

const flowOfSides = <TExpenseFlowType extends string>(
  input: ResolveAmountFlowInput<TExpenseFlowType>,
): { flowType: 'income' | TExpenseFlowType; amount: number } => {
  if (input.sourceType === 'receipt') {
    const receiptFlowType =
      input.receiptUsesTransactionType === false
        ? input.expenseFlowType
        : input.transactionType === 'income'
          ? 'income'
          : input.expenseFlowType;

    return {
      flowType: receiptFlowType,
      amount: parseAmount(input.amount),
    };
  }

  const debit = parseAmount(input.debit);
  if (debit > 0) {
    return {
      flowType: input.expenseFlowType,
      amount: debit,
    };
  }

  const credit = parseAmount(input.credit);
  if (credit > 0) {
    return {
      flowType: 'income',
      amount: credit,
    };
  }

  return {
    flowType: input.transactionType === 'income' ? 'income' : input.expenseFlowType,
    amount: parseAmount(input.amount),
  };
};

export const resolveAmountFlow = <TExpenseFlowType extends string>(
  input: ResolveAmountFlowInput<TExpenseFlowType>,
): { flowType: 'income' | TExpenseFlowType; amount: number } => {
  const flow = flowOfSides(input);
  // A refund is spending taken off, not income: negative, in the spending tab.
  return input.refund && input.transactionType === 'income' && flow.flowType === 'income'
    ? { flowType: input.expenseFlowType, amount: -flow.amount }
    : flow;
};

export const formatDateISO = (date: Date): string => {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/**
 * The rows of a Top bar chart: the converted records put under the workspace
 * currency so one bar is one payee or category whatever its currencies were,
 * and none while a currency has no rate (no rate, no figure).
 */
export const chartRowsOf = <TRecord extends { currencyValue: string }, TRow>(
  converted: TRecord[],
  unrated: string[],
  workspaceCurrency: string,
  aggregate: (records: TRecord[]) => TRow[],
): TRow[] =>
  unrated.length > 0
    ? []
    : aggregate(converted.map(record => ({ ...record, currencyValue: workspaceCurrency })));

/**
 * Table rows stay in their own currency, but their order follows what each is
 * worth in the workspace currency: a row in yen never outranks one in euros by
 * its face value. `converted` holds the same rows (same ids) with converted totals.
 */
export const sortRowsByConverted = <
  TRow extends { id: string; total: number; average: number },
  TKey,
>(
  rows: TRow[],
  converted: TRow[],
  sort: (rows: TRow[], key: TKey) => TRow[],
  key: TKey,
): TRow[] => {
  const worth = new Map(converted.map(row => [row.id, row]));
  const own = new Map(rows.map(row => [row.id, row]));
  const swapped = rows.map(row => ({
    ...row,
    total: worth.get(row.id)?.total ?? row.total,
    average: worth.get(row.id)?.average ?? row.average,
  }));
  return sort(swapped, key).map(row => own.get(row.id) as TRow);
};
