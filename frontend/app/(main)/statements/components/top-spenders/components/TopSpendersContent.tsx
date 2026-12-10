'use client';

import { MissingRatesBanner } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { AnalyticsFlowSection } from '@/app/(main)/statements/components/analytics/flow/AnalyticsFlowSection';
import type { AnalyticsViewMode } from '@/app/(main)/statements/components/analytics/flow/analytics-flow.types';
import { TopSpendersLeaderboard } from '@/app/(main)/statements/components/top-spenders/components/TopSpendersLeaderboard';
import { TopSpendersStatCards } from '@/app/(main)/statements/components/top-spenders/components/TopSpendersStatCards';
import type { useTopSpendersViewModel } from '@/app/(main)/statements/components/top-spenders/hooks/useTopSpendersViewModel';

type Props = { vm: ReturnType<typeof useTopSpendersViewModel> };

function TopSpendersLeaderboardSection({ vm }: Props): React.JSX.Element {
  const isIncomeView = vm.activeFlowType === 'income';
  const { labels, workspaceCurrency } = vm;
  const sourceLabels = {
    sourceBank: labels.sourceBank,
    sourceReceipt: labels.sourceReceipt,
    sourceManual: labels.sourceManual,
    sourceCrypto: labels.sourceCrypto,
  };
  const columnLabels = {
    company: labels.company,
    manualRows: labels.manualRows,
    source: labels.source,
    operations: labels.operations,
    average: labels.average,
    amount: labels.amount,
    lastOperation: labels.lastOperation,
  };
  const sortLabels = {
    sortByAmount: labels.sortByAmount,
    sortByAverage: labels.sortByAverage,
    sortByOperations: labels.sortByOperations,
  };
  return (
    <TopSpendersLeaderboard
      rows={vm.sortedAggregatedRows}
      sortKey={vm.sortKey}
      onSortChange={vm.setSortKey}
      onRowClick={vm.setSelectedRowId}
      title={isIncomeView ? labels.incomeLeaderboard : labels.leaderboard}
      currency={workspaceCurrency}
      sourceLabels={sourceLabels}
      sortLabels={sortLabels}
      columnLabels={columnLabels}
      emptyLabel={labels.comparisonNoData}
    />
  );
}

function TopSpendersNumbers({ vm }: Props): React.JSX.Element {
  const isIncomeView = vm.activeFlowType === 'income';
  const { labels, workspaceCurrency } = vm;
  // No rate, no figure: cards and rows summing only the rows that converted would read as the whole.
  if (vm.failed) {
    return (
      <p role="alert" style={{ color: 'var(--text-muted)', fontSize: 14 }}>
        {labels.loadError}
      </p>
    );
  }
  // Nothing is counted yet: no banner about rates until the answer says one is missing.
  if (vm.loading) {
    return <div aria-busy="true" />;
  }
  if (vm.unrated.length > 0 || !vm.totals) {
    return <MissingRatesBanner notCounted={vm.unrated} missing={vm.missing} />;
  }
  return (
    <>
      <TopSpendersStatCards
        totals={vm.totals}
        comparison={vm.comparison}
        isIncomeView={isIncomeView}
        primaryMetricLabel={isIncomeView ? labels.totalIncome : labels.totalSpend}
        statementsLabel={labels.statementsSpend}
        receiptsLabel={labels.receiptsSpend}
        operationsLabel={labels.totalOperations}
        currency={workspaceCurrency}
        noDataLabel={labels.comparisonNoData}
        vsPreviousPeriodLabel={labels.vsPreviousPeriod}
      />
      {/* The period before has a currency with no rate: why no change is shown. */}
      {vm.previousMissing?.length ? (
        <MissingRatesBanner
          notCounted={vm.previousMissing.map(gap => gap.currency)}
          missing={vm.previousMissing}
        />
      ) : null}
      <TopSpendersLeaderboardSection vm={vm} />
    </>
  );
}

/**
 * Chart mode is the illustration alone; table mode holds every figure. The
 * cards stay with the table: they count statements, the chart transactions,
 * and side by side the two totals would read as a contradiction.
 */
export function TopSpendersContent({
  vm,
  viewMode,
  month,
}: Props & { viewMode: AnalyticsViewMode; month: Date }): React.JSX.Element {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {viewMode === 'chart' ? (
        <AnalyticsFlowSection
          groupBy="category-merchant"
          flowType={vm.activeFlowType}
          month={month}
          resolvedTheme={vm.resolvedTheme}
          labels={vm.labels}
        />
      ) : (
        <TopSpendersNumbers vm={vm} />
      )}
    </div>
  );
}
