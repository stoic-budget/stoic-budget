'use client';

import {
  SortableHeader,
  sortedCellStyle,
} from '@/app/(main)/statements/components/analytics/AnalyticsSortableColumns';
import { AnalyticsSourceBadge } from '@/app/(main)/statements/components/analytics/AnalyticsSourceBadge';
import { useAnalyticsMoney } from '@/app/(main)/statements/components/analytics/useAnalyticsMoney';
import type {
  AggregateSortKey,
  TopSpenderAggregateRow,
  TopSpenderSourceChannel,
} from '@/app/(main)/statements/components/top-spenders/top-spenders.types';
import { EmptyStateIllustration } from '@/app/components/ui/EmptyStateIllustration';
import { PRIVATE_CLASS } from '@/app/components/ui/private-amount';
import { TextTabs } from '@/app/components/ui/text-tabs';
import { formatStoredDate } from '@/app/lib/user-format-store';

type SourceLabels = {
  sourceBank: string;
  sourceReceipt: string;
  sourceManual: string;
  sourceCrypto: string;
};
type SortLabels = { sortByAmount: string; sortByAverage: string; sortByOperations: string };
type ColumnLabels = {
  company: string;
  manualRows: string;
  source: string;
  operations: string;
  average: string;
  amount: string;
  lastOperation: string;
};

type Props = {
  rows: TopSpenderAggregateRow[];
  sortKey: AggregateSortKey;
  onSortChange: (key: AggregateSortKey) => void;
  onRowClick: (id: string) => void;
  title: string;
  currency: string;
  sourceLabels: SourceLabels;
  sortLabels: SortLabels;
  columnLabels: ColumnLabels;
  emptyLabel: string;
};

const SORT_KEYS: AggregateSortKey[] = ['amount', 'average', 'operations'];

type RowProps = {
  row: TopSpenderAggregateRow;
  sortKey: AggregateSortKey;
  sourceLabels: SourceLabels;
  manualLabel: string;
  onRowClick: (id: string) => void;
};

function LeaderboardRow({
  row,
  sortKey,
  sourceLabels,
  manualLabel,
  onRowClick,
}: RowProps): React.JSX.Element {
  const money = useAnalyticsMoney();
  const lastDate =
    row.lastDate && !Number.isNaN(new Date(row.lastDate).getTime())
      ? formatStoredDate(row.lastDate)
      : '-';
  return (
    <tr style={{ color: 'var(--foreground)', borderTop: '1px solid var(--border)' }}>
      <td style={{ padding: '8px 16px 8px 0', fontWeight: 500, color: 'var(--foreground)' }}>
        <button
          type="button"
          style={{
            textAlign: 'left',
            color: 'var(--foreground)',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            padding: 0,
            fontSize: 14,
          }}
          onClick={() => onRowClick(row.id)}
        >
          {row.company || manualLabel}
        </button>
      </td>
      <td style={{ padding: '8px 16px 8px 0' }}>
        <AnalyticsSourceBadge
          sourceChannel={row.sourceChannel as TopSpenderSourceChannel}
          labels={sourceLabels}
        />
      </td>
      <td style={sortedCellStyle('operations', sortKey)}>{row.count}</td>
      <td className={PRIVATE_CLASS} style={sortedCellStyle('average', sortKey)}>
        {money(row.average, row.currency)}
      </td>
      <td className={PRIVATE_CLASS} style={sortedCellStyle('amount', sortKey)}>
        {money(row.total, row.currency)}
      </td>
      <td style={{ padding: '8px 0', textAlign: 'right', color: 'var(--muted-foreground)' }}>
        {lastDate}
      </td>
    </tr>
  );
}

export function TopSpendersLeaderboard({
  rows,
  sortKey,
  onSortChange,
  onRowClick,
  title,
  sourceLabels,
  sortLabels,
  columnLabels,
  emptyLabel,
}: Props): React.JSX.Element {
  const sortKeyLabels: Record<AggregateSortKey, string> = {
    amount: sortLabels.sortByAmount,
    average: sortLabels.sortByAverage,
    operations: sortLabels.sortByOperations,
  };
  return (
    <div>
      <div
        style={{
          marginBottom: 8,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 500, color: 'var(--foreground)' }}>
            {title}
          </h3>
          <span style={{ fontSize: 14, color: 'var(--text-muted)' }}>{rows.length}</span>
        </div>
        {/* Sort order as text tabs, like every other switch on the page. */}
        <TextTabs
          value={sortKey}
          onChange={onSortChange}
          ariaLabel={sortKeyLabels[sortKey]}
          options={SORT_KEYS.map(key => ({ value: key, label: sortKeyLabels[key] }))}
        />
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ minWidth: '100%', fontSize: 14, borderCollapse: 'collapse' }}>
          <thead>
            <tr
              style={{
                textAlign: 'left',
                fontSize: 13,
                fontWeight: 500,
                color: 'var(--text-muted)',
              }}
            >
              <th style={{ padding: '8px 16px 8px 0' }}>{columnLabels.company}</th>
              <th style={{ padding: '8px 16px 8px 0' }}>{columnLabels.source}</th>
              <SortableHeader
                column="operations"
                sortKey={sortKey}
                label={columnLabels.operations}
              />
              <SortableHeader column="average" sortKey={sortKey} label={columnLabels.average} />
              <SortableHeader column="amount" sortKey={sortKey} label={columnLabels.amount} />
              <th style={{ padding: '8px 0', textAlign: 'right' }}>{columnLabels.lastOperation}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ padding: '32px 0', textAlign: 'center' }}>
                  <EmptyStateIllustration name="money-bag" size="md" />
                  <span style={{ color: 'var(--muted-foreground)' }}>{emptyLabel}</span>
                </td>
              </tr>
            ) : null}
            {rows.slice(0, 60).map(row => (
              <LeaderboardRow
                key={row.id}
                row={row}
                sortKey={sortKey}
                sourceLabels={sourceLabels}
                manualLabel={columnLabels.manualRows}
                onRowClick={onRowClick}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
