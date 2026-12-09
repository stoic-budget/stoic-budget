import { useMemo } from 'react';
import {
  buildPreviousPeriodRange,
  chartRowsOf,
  getComparisonDelta,
  sortRowsByConverted,
} from '@/app/(main)/statements/components/shared-analytics.utils';
import {
  buildTopCategoriesBarChart,
  buildTopCategoriesSourceChart,
  buildTopCategoriesTrendChart,
} from '@/app/(main)/statements/components/top-categories.chart';
import type {
  CategorySortKey,
  TopCategoryAggregateRow,
  TopCategoryFlowType,
  TopCategoryRecord,
} from '@/app/(main)/statements/components/top-categories.utils';
import {
  createCategoryAggregateRows,
  sortCategoryRows,
} from '@/app/(main)/statements/components/top-categories.utils';
import { getRecordDate } from '@/app/lib/analytics-common';
import { rowCurrency } from '@/app/lib/currency';
import { usePrivacyMode } from '@/app/lib/privacy-mode';
import { useCurrencyConversion } from '@/app/lib/useCurrencyConversion';

type Params = {
  flowFilteredRecords: TopCategoryRecord[];
  flowRecordsWithoutDateFilter: TopCategoryRecord[];
  activeFlowType: TopCategoryFlowType;
  sortKey: CategorySortKey;
  workspaceCurrency: string;
  resolvedTheme: string | undefined;
  sourceStatementLabel: string;
  sourceReceiptLabel: string;
  totalIncomeLabel: string;
  totalSpendLabel: string;
};

type Totals = { total: number; statementTotal: number; receiptTotal: number; operations: number };
type PeriodRange = { start: Date; end: Date } | null;

export type TopCategoriesAggregationReturn = {
  sortedAggregatedRows: TopCategoryAggregateRow[];
  totals: Totals;
  comparison: {
    total: ReturnType<typeof getComparisonDelta>;
    statementTotal: ReturnType<typeof getComparisonDelta>;
    receiptTotal: ReturnType<typeof getComparisonDelta>;
    operations: ReturnType<typeof getComparisonDelta>;
  } | null;
  topCategoriesChart: unknown;
  sourceChart: unknown;
  trendChart: unknown;
  /** Currencies with no rate: their records are left out of every figure. */
  unrated: string[];
};

const buildTotals = (records: TopCategoryRecord[]): Totals => ({
  total:
    records.filter(r => r.sourceType === 'statement').reduce((s, r) => s + r.amount, 0) +
    records.filter(r => r.sourceType === 'receipt').reduce((s, r) => s + r.amount, 0),
  statementTotal: records
    .filter(r => r.sourceType === 'statement')
    .reduce((s, r) => s + r.amount, 0),
  receiptTotal: records.filter(r => r.sourceType === 'receipt').reduce((s, r) => s + r.amount, 0),
  operations: records.length,
});

const computeAggregatedRows = (
  records: TopCategoryRecord[],
  workspaceCurrency: string,
): TopCategoryAggregateRow[] => {
  const rows = createCategoryAggregateRows(records);
  return rows.map(row => ({
    ...row,
    currency: rowCurrency(row.currency, workspaceCurrency),
  }));
};

const computePeriodRange = (records: TopCategoryRecord[]): PeriodRange => {
  const points = records
    .map(r => getRecordDate(r))
    .filter((d): d is Date => Boolean(d))
    .sort((a, b) => a.getTime() - b.getTime());
  if (points.length === 0) {
    return null;
  }
  return { start: points[0], end: points[points.length - 1] };
};

const computePreviousTotals = (range: PeriodRange, records: TopCategoryRecord[]): Totals | null => {
  if (!range) {
    return null;
  }
  const prev = buildPreviousPeriodRange(range.start, range.end);
  if (!prev) {
    return null;
  }
  const prevRecords = records.filter(r => {
    const d = getRecordDate(r);
    return d && d >= prev.start && d <= prev.end;
  });
  return buildTotals(prevRecords);
};

export const useTopCategoriesAggregation = ({
  flowFilteredRecords,
  flowRecordsWithoutDateFilter,
  activeFlowType,
  sortKey,
  workspaceCurrency,
  resolvedTheme,
  sourceStatementLabel,
  sourceReceiptLabel,
  totalIncomeLabel,
  totalSpendLabel,
}: Params): TopCategoriesAggregationReturn => {
  const privacy = usePrivacyMode();
  const aggregatedRows = useMemo(
    () => computeAggregatedRows(flowFilteredRecords, workspaceCurrency),
    [flowFilteredRecords, workspaceCurrency],
  );
  const {
    convert,
    unrated: unratedAll,
    unratedIn,
  } = useCurrencyConversion(flowRecordsWithoutDateFilter, workspaceCurrency);
  const convertedFlowRecords = useMemo(
    () =>
      flowFilteredRecords.map(r => ({
        ...r,
        amount: convert(r.amount, r.currencyValue, r.dateValue),
      })),
    [flowFilteredRecords, convert],
  );
  const sortedAggregatedRows = useMemo(
    () =>
      sortRowsByConverted(
        aggregatedRows,
        computeAggregatedRows(convertedFlowRecords, workspaceCurrency),
        sortCategoryRows,
        sortKey,
      ),
    [aggregatedRows, convertedFlowRecords, workspaceCurrency, sortKey],
  );
  const convertedRecordsWithoutDateFilter = useMemo(
    () =>
      flowRecordsWithoutDateFilter.map(r => ({
        ...r,
        amount: convert(r.amount, r.currencyValue, r.dateValue),
      })),
    [flowRecordsWithoutDateFilter, convert],
  );
  const totals = useMemo(() => buildTotals(convertedFlowRecords), [convertedFlowRecords]);
  // The bars compare rows in one currency: a row in yen never outweighs a row in euros by its face value.
  const chartRows = useMemo(
    () =>
      chartRowsOf(
        convertedFlowRecords,
        unratedIn(flowFilteredRecords),
        workspaceCurrency,
        records => sortCategoryRows(computeAggregatedRows(records, workspaceCurrency), sortKey),
      ),
    [convertedFlowRecords, flowFilteredRecords, unratedIn, workspaceCurrency, sortKey],
  );

  const currentPeriodRange = useMemo(
    () => computePeriodRange(convertedFlowRecords),
    [convertedFlowRecords],
  );
  const previousPeriodTotals = useMemo(
    () => computePreviousTotals(currentPeriodRange, convertedRecordsWithoutDateFilter),
    [currentPeriodRange, convertedRecordsWithoutDateFilter],
  );
  // An earlier month with a row without a rate makes the change unknown, not a smaller base.
  const comparison = useMemo(() => {
    if (!previousPeriodTotals || unratedAll.length > 0) {
      return null;
    }
    return {
      total: getComparisonDelta(totals.total, previousPeriodTotals.total),
      statementTotal: getComparisonDelta(
        totals.statementTotal,
        previousPeriodTotals.statementTotal,
      ),
      receiptTotal: getComparisonDelta(totals.receiptTotal, previousPeriodTotals.receiptTotal),
      operations: getComparisonDelta(totals.operations, previousPeriodTotals.operations),
    };
  }, [totals, previousPeriodTotals, unratedAll]);
  const topCategoriesChart = useMemo(
    () => buildTopCategoriesBarChart(chartRows, resolvedTheme, privacy),
    [chartRows, resolvedTheme, privacy],
  );
  const sourceChart = useMemo(
    () =>
      buildTopCategoriesSourceChart(
        totals,
        {
          sourceStatement: sourceStatementLabel,
          sourceReceipt: sourceReceiptLabel,
        },
        workspaceCurrency,
      ),
    [totals, sourceStatementLabel, sourceReceiptLabel, workspaceCurrency],
  );
  const trendChart = useMemo(
    () =>
      buildTopCategoriesTrendChart(
        convertedFlowRecords,
        activeFlowType,
        { totalIncome: totalIncomeLabel, totalSpend: totalSpendLabel },
        resolvedTheme,
        workspaceCurrency,
        privacy,
      ),
    [
      convertedFlowRecords,
      activeFlowType,
      totalIncomeLabel,
      totalSpendLabel,
      resolvedTheme,
      workspaceCurrency,
      privacy,
    ],
  );
  // Only the period on screen blanks its figures: an old row without a rate does not.
  const unrated = unratedIn(flowFilteredRecords);
  return {
    sortedAggregatedRows,
    totals,
    comparison,
    topCategoriesChart,
    sourceChart,
    trendChart,
    unrated,
  };
};
