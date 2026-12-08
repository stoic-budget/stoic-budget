import { useMemo } from 'react';
import { useMonthFilters } from '@/app/(main)/statements/components/analytics/flow/useMonthFilters';
import type { StatementFilterItem } from '@/app/(main)/statements/components/filters/statement-filters';
import {
  type TopSpendersAggregationReturn,
  useTopSpendersAggregation,
} from '@/app/(main)/statements/components/top-spenders/hooks/useTopSpendersAggregation';
import {
  type FromOption,
  useTopSpendersRecords,
} from '@/app/(main)/statements/components/top-spenders/hooks/useTopSpendersRecords';
import type { useTopSpendersState } from '@/app/(main)/statements/components/top-spenders/hooks/useTopSpendersState';
import type {
  TopSpenderAggregateRow,
  TopSpenderRecord,
} from '@/app/(main)/statements/components/top-spenders/top-spenders.types';
import { useAnalyticsData } from '@/app/(main)/statements/hooks/useAnalyticsData';
import { getRecordDate } from '@/app/lib/analytics-common';

type StatementWithWorkspace = StatementFilterItem & {
  workspaceId?: string;
  workspaceName?: string;
};
type WorkspaceLike = { id: string; name?: string | null };

type Params = {
  user: unknown;
  currentWorkspace: WorkspaceLike | null | undefined;
  workspaces: WorkspaceLike[];
  workspaceCurrency: string;
  resolvedTheme: string | undefined;
  labels: Record<string, string>;
  month: Date;
  state: ReturnType<typeof useTopSpendersState>;
};

export type TopSpendersDataReturn = TopSpendersAggregationReturn & {
  loading: boolean;
  flowFilteredRecords: TopSpenderRecord[];
  fromOptions: FromOption[];
  currencyOptions: string[];
  selectedRow: TopSpenderAggregateRow | null;
  drillDownRecords: TopSpenderRecord[];
};

const filterDrillDownRecords = (
  selectedRow: TopSpenderAggregateRow,
  records: TopSpenderRecord[],
): TopSpenderRecord[] => {
  const company = selectedRow.company.trim().toLowerCase();
  const matches = (r: TopSpenderRecord): boolean =>
    r.flowType === selectedRow.flowType &&
    r.sourceChannel === selectedRow.sourceChannel &&
    r.company.trim().toLowerCase() === company;
  const byDate = (a: TopSpenderRecord, b: TopSpenderRecord): number =>
    (getRecordDate(b)?.getTime() ?? 0) - (getRecordDate(a)?.getTime() ?? 0);
  // A statement's days are one line, as in the Operations count: its sum, by its latest day.
  const documents = new Map<string, TopSpenderRecord>();
  for (const record of records.filter(matches).sort(byDate)) {
    const id = record.countId ?? record.id;
    const seen = documents.get(id);
    documents.set(id, seen ? { ...seen, amount: seen.amount + record.amount } : record);
  }
  return Array.from(documents.values());
};

export const useTopSpendersData = ({
  user,
  currentWorkspace,
  workspaces,
  workspaceCurrency,
  resolvedTheme,
  labels,
  month,
  state,
}: Params): TopSpendersDataReturn => {
  const { statements, transactions, receipts, loading } = useAnalyticsData({
    user,
    currentWorkspace,
    workspaces,
    workspaceFilter: state.workspaceFilter,
    currentWorkspaceLabel: labels.currentWorkspace,
    // The companies are summed from their confirmed rows, not the files' totals.
    includeTransactions: true,
    errorToastMessage: labels.loadError,
  });

  const monthFilters = useMonthFilters(month);
  const { flowFilteredRecords, flowRecordsWithoutDateFilter, fromOptions, currencyOptions } =
    useTopSpendersRecords({
      statements,
      transactions,
      receipts,
      workspaceCurrency,
      appliedFilters: monthFilters,
      searchInput: state.searchInput,
      activeFlowType: state.activeFlowType,
    });
  const {
    sortedAggregatedRows,
    totals,
    comparison,
    topCompaniesChart,
    sourceChart,
    trendChart,
    unrated,
  } = useTopSpendersAggregation({
    flowFilteredRecords,
    flowRecordsWithoutDateFilter,
    activeFlowType: state.activeFlowType,
    sortKey: state.sortKey,
    workspaceCurrency,
    resolvedTheme,
    sourceStatementLabel: labels.sourceStatement,
    sourceReceiptLabel: labels.sourceReceipt,
    totalIncomeLabel: labels.totalIncome,
    totalSpendLabel: labels.totalSpend,
  });
  const selectedRow = useMemo(
    () => sortedAggregatedRows.find(r => r.id === state.selectedRowId) ?? null,
    [sortedAggregatedRows, state.selectedRowId],
  );
  const drillDownRecords = useMemo(
    () => (selectedRow ? filterDrillDownRecords(selectedRow, flowFilteredRecords) : []),
    [selectedRow, flowFilteredRecords],
  );
  return {
    loading,
    flowFilteredRecords,
    fromOptions,
    currencyOptions,
    sortedAggregatedRows,
    totals,
    comparison,
    topCompaniesChart,
    sourceChart,
    trendChart,
    unrated,
    selectedRow,
    drillDownRecords,
  };
};
