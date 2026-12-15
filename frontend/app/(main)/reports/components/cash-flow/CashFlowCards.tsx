'use client';

import type React from 'react';
import { useState } from 'react';
import { DashboardCard } from '@/app/components/dashboard/ui';
import { EmptyState } from '@/app/components/ui/EmptyState';
import { LazyECharts } from '@/app/components/ui/lazy-echarts';
import { TextTabs } from '@/app/components/ui/text-tabs';
import { CashFlowTreemap } from './CashFlowTreemap';
import { CategoryTable } from './CategoryTable';
import { cashFlowChartHeight } from './cash-flow.chart';
import type { CashFlowMapData } from './useCashFlowMap';

/** The lines drawing in again after the period changes: the first draw's animation, shortened. */
const SWITCH_ANIMATION = { animationDuration: 400, animationEasing: 'cubicOut' } as const;

type Props = {
  data: CashFlowMapData;
  option: Record<string, unknown> | null;
  sankeyEvents: Record<string, (params: Parameters<SankeyClick>[0]) => void>;
  onOpenCategory: (categoryId: string) => void;
  previousLabel: string;
  text: (key: string, fallback: string) => string;
  formatAmount: (value: number) => string;
  formatWhole: (value: number) => string;
};

type SankeyClick = (params: {
  dataType?: string;
  name?: string;
  data?: { target?: string };
}) => void;

/** The two figures under the tiles: where the money went, and the categories. */
export function CashFlowCards({
  data,
  option,
  sankeyEvents,
  onOpenCategory,
  previousLabel,
  text,
  formatAmount,
  formatWhole,
}: Props): React.JSX.Element {
  const [view, setView] = useState<'map' | 'table'>('map');
  // ECharts plays a sankey's line reveal only on a chart's first draw, so each new period's
  // data is drawn on a remounted chart (keyed by `redraws`), as on the dashboard. Keyed to the
  // data object: the placeholder kept on screen while the next period loads is the same one.
  const [drawnData, setDrawnData] = useState(data);
  const [redraws, setRedraws] = useState(0);
  if (data !== drawnData) {
    setRedraws(redraws + 1);
    setDrawnData(data);
  }
  // No rate, no figure: a chart drawn without the unrated rows would read as the whole.
  const unrated = data.missing.length > 0;
  const empty = (
    <EmptyState
      illustration="cash-bundle"
      description={text('cfEmpty', 'No money moved in this period')}
      compact
    />
  );
  const table = (
    <CategoryTable
      data={data}
      previousLabel={previousLabel || text('cfPreviousPeriod', 'Period before')}
      text={text}
      formatTile={formatWhole}
    />
  );
  const mapped = !unrated && data.treemap.length > 1;
  // Unknown, as the tiles above; the note over them says which rate is missing.
  const unknown = <p style={{ fontSize: 30, color: 'var(--foreground)' }}>—</p>;

  const sankey = () => {
    if (unrated) return unknown;
    if (data.sankey.links.length === 0 || !option) return empty;
    return (
      <LazyECharts
        key={redraws}
        option={redraws > 0 ? { ...option, ...SWITCH_ANIMATION } : option}
        style={{ height: cashFlowChartHeight(data), width: '100%' }}
        notMerge
        onEvents={sankeyEvents}
      />
    );
  };
  const categories = () => {
    // The table dashes each category that holds an unrated row.
    if (unrated) return data.expense.categories.length > 0 ? table : unknown;
    if (data.treemap.length === 0) return empty;
    if (view === 'map' && mapped) {
      return (
        <CashFlowTreemap
          items={data.treemap}
          formatAmount={formatAmount}
          onOpen={onOpenCategory}
          backLabel={text('filterAllCategories', 'All categories')}
        />
      );
    }
    return table;
  };

  return (
    <>
      <DashboardCard title={text('cfSankeyTitle', 'Where the money went')}>
        {sankey()}
      </DashboardCard>

      {/* One card for the categories: the map by size, or the same numbers as a table. */}
      <DashboardCard
        title={text('cfComparisonTitle', 'By category')}
        subtitle={
          view === 'map' && mapped
            ? text('cfTreemapHint', 'Click a category to see its subcategories')
            : undefined
        }
        action={
          mapped ? (
            <TextTabs
              value={view}
              onChange={setView}
              ariaLabel={text('cfComparisonTitle', 'By category')}
              options={[
                { value: 'map', label: text('cfViewMap', 'Map') },
                { value: 'table', label: text('cfViewTable', 'Table') },
              ]}
            />
          ) : undefined
        }
      >
        {categories()}
      </DashboardCard>
    </>
  );
}
