import { useMemo } from 'react';
import {
  chartRowsOf,
  sortRowsByConverted,
} from '@/app/(main)/statements/components/shared-analytics.utils';
import type {
  AggregateSortKey,
  TopMerchantAggregateRow,
  TopMerchantFlowType,
  TopMerchantRecord,
} from '@/app/(main)/statements/components/top-merchants/top-merchants.types';
import {
  buildTopMerchantsBarChart,
  buildTopMerchantsSourceChart,
  buildTopMerchantsTrendChart,
} from '@/app/(main)/statements/components/top-merchants.chart';
import {
  buildPreviousPeriodRange,
  getComparisonDelta,
  sortAggregateRows,
} from '@/app/(main)/statements/components/top-merchants.utils';
import { getRecordDate } from '@/app/lib/analytics-common';
import { rowCurrency } from '@/app/lib/currency';
import { usePrivacyMode } from '@/app/lib/privacy-mode';
import { useCurrencyConversion } from '@/app/lib/useCurrencyConversion';

type Params = {
  flowFilteredRecords: TopMerchantRecord[];
  flowRecordsWithoutDateFilter: TopMerchantRecord[];
  activeFlowType: TopMerchantFlowType;
  sortKey: AggregateSortKey;
  workspaceCurrency: string;
  resolvedTheme: string | undefined;
  sourceStatementLabel: string;
  sourceReceiptLabel: string;
  totalIncomeLabel: string;
  totalSpendLabel: string;
};

type Totals = { total: number; statementTotal: number; receiptTotal: number; operations: number };
type PeriodRange = { start: Date; end: Date } | null;

export type TopMerchantsAggregationReturn = {
  sortedAggregatedRows: TopMerchantAggregateRow[];
  totals: Totals;
  comparison: {
    total: ReturnType<typeof getComparisonDelta>;
    statementTotal: ReturnType<typeof getComparisonDelta>;
    receiptTotal: ReturnType<typeof getComparisonDelta>;
    operations: ReturnType<typeof getComparisonDelta>;
  } | null;
  topMerchantsChart: unknown;
  sourceChart: unknown;
  trendChart: unknown;
  /** Currencies with no rate: their records are left out of every figure. */
  unrated: string[];
};

const buildTotals = (records: TopMerchantRecord[]): Totals => ({
  total:
    records.filter(r => r.sourceType === 'statement').reduce((s, r) => s + r.amount, 0) +
    records.filter(r => r.sourceType === 'receipt').reduce((s, r) => s + r.amount, 0),
  statementTotal: records
    .filter(r => r.sourceType === 'statement')
    .reduce((s, r) => s + r.amount, 0),
  receiptTotal: records.filter(r => r.sourceType === 'receipt').reduce((s, r) => s + r.amount, 0),
  operations: records.length,
});

const updateAggregateEntry = (
  existing: TopMerchantAggregateRow,
  record: TopMerchantRecord,
  date: string,
): void => {
  existing.count += 1;
  existing.total += record.amount;
  existing.average = existing.total / existing.count;
  existing.lastDate =
    new Date(date).getTime() > new Date(existing.lastDate || 0).getTime()
      ? date
      : existing.lastDate;
};

const computeAggregatedRows = (
  records: TopMerchantRecord[],
  workspaceCurrency: string,
): TopMerchantAggregateRow[] => {
  const aggregate = new Map<string, TopMerchantAggregateRow>();
  records.forEach(record => {
    const normalizedMerchant = (record.merchant || '').trim() || 'Unknown';
    const recordCurrency = rowCurrency(record.currencyValue, workspaceCurrency);
    const key = `${record.flowType}:${record.sourceChannel}:${recordCurrency}:${normalizedMerchant.toLowerCase()}`;
    const existing = aggregate.get(key);
    const date = record.dateValue || record.createdAt || '';
    if (!existing) {
      aggregate.set(key, {
        id: key,
        merchant: normalizedMerchant,
        sourceType: record.sourceType,
        sourceChannel: record.sourceChannel,
        flowType: record.flowType,
        count: 1,
        total: record.amount,
        average: record.amount,
        lastDate: date,
        currency: recordCurrency,
      });
      return;
    }
    updateAggregateEntry(existing, record, date);
  });
  return Array.from(aggregate.values());
};

const computePeriodRange = (records: TopMerchantRecord[]): PeriodRange => {
  const points = records
    .map(r => getRecordDate(r))
    .filter((d): d is Date => Boolean(d))
    .sort((a, b) => a.getTime() - b.getTime());
  if (points.length === 0) {
    return null;
  }
  return { start: points[0], end: points[points.length - 1] };
};

const computePreviousTotals = (range: PeriodRange, records: TopMerchantRecord[]): Totals | null => {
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

export const useTopMerchantsAggregation = ({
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
}: Params): TopMerchantsAggregationReturn => {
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
        sortAggregateRows,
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
        records => sortAggregateRows(computeAggregatedRows(records, workspaceCurrency), sortKey),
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
  const topMerchantsChart = useMemo(
    () => buildTopMerchantsBarChart(chartRows, resolvedTheme, privacy),
    [chartRows, resolvedTheme, privacy],
  );
  const sourceChart = useMemo(
    () =>
      buildTopMerchantsSourceChart(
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
      buildTopMerchantsTrendChart(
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
    topMerchantsChart,
    sourceChart,
    trendChart,
    unrated,
  };
};
