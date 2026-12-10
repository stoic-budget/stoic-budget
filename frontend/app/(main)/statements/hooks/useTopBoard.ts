'use client';

import { useMemo } from 'react';
import type {
  AggregateSortKey,
  SourceChannel,
} from '@/app/(main)/statements/components/shared-analytics.utils';
import { sortAggregateRows } from '@/app/(main)/statements/components/shared-analytics.utils';
import {
  type TopGroupBy,
  useTopLeaderboard,
} from '@/app/(main)/statements/hooks/useTopLeaderboard';
import type { TopLeaderboard } from '@/app/lib/contracts';

type FlowType = 'spend' | 'income';

/** A table row as the server answers it, with the fields every Top table shares. */
export type TopBoardRow = TopLeaderboard['rows'][number] & {
  sourceType: 'statement';
  flowType: FlowType;
  currency: string;
};

/** One operation behind a row, in the currency it was booked in. */
export type TopDrillRecord = {
  id: string;
  dateValue: string;
  sourceChannel: SourceChannel;
  workspaceName?: string;
  amount: number;
  currencyValue: string;
};

/** What the Top views read: the server's figures, `null` and `unrated` while a rate is missing. */
export type TopBoardData<TRow> = {
  loading: boolean;
  /** The request failed: say so, never an empty panel. */
  failed: boolean;
  /** No counted rows in the period (an unrated period is not empty: its banner shows). */
  isEmpty: boolean;
  sortedAggregatedRows: TRow[];
  totals: TopLeaderboard['totals'];
  comparison: TopLeaderboard['comparison'];
  /** The currencies the server had no rate for: the figures are not shown while there are any. */
  unrated: string[];
  /** The same, each with the first day a rate is missing from. */
  missing: TopLeaderboard['missing'];
  /** The currencies that leave the change against the period before unknown. */
  previousMissing?: TopLeaderboard['missing'];
  selectedRow: TRow | null;
  drillDownRecords: TopDrillRecord[];
  /** The chosen row's operations are still loading: not the same as having none. */
  drillLoading: boolean;
};

type Params = {
  groupBy: TopGroupBy;
  flowType: FlowType;
  sortKey: AggregateSortKey;
  selectedRowId: string | null;
  month: Date;
  workspaceName: string | undefined;
};

const NO_RATES: string[] = [];
const NO_GAPS: TopLeaderboard['missing'] = [];

/**
 * The data layer of the Top categories, payees and spenders tables: one server answer per table,
 * sorted by the column picked. No row is chosen and no money is added here.
 */
export function useTopBoard<TRow extends TopBoardRow>(
  { groupBy, flowType, sortKey, selectedRowId, month, workspaceName }: Params,
  toRow: (row: TopBoardRow) => TRow,
): TopBoardData<TRow> {
  const type = flowType === 'income' ? 'income' : 'expense';
  const table = useTopLeaderboard(groupBy, type, month);
  const data = table.data;
  const rows = useMemo(
    () =>
      sortAggregateRows(
        (data?.rows ?? []).map(row =>
          toRow({ ...row, sourceType: 'statement', flowType, currency: data?.currency ?? '' }),
        ),
        sortKey,
      ),
    [data, flowType, sortKey, toRow],
  );
  const selectedRow = useMemo(
    () => rows.find(row => row.id === selectedRowId) ?? null,
    [rows, selectedRowId],
  );
  const drill = useTopLeaderboard(groupBy, type, month, selectedRow ? selectedRow.id : null);
  const drillDownRecords = useMemo(
    () =>
      selectedRow
        ? (drill.data?.records ?? []).map(record => ({
            id: record.id,
            dateValue: record.date,
            sourceChannel: record.sourceChannel,
            workspaceName,
            amount: record.amount,
            currencyValue: record.currency,
          }))
        : [],
    [selectedRow, drill.data, workspaceName],
  );
  const missing = data?.missing;
  return {
    loading: table.isPending,
    failed: table.isError,
    isEmpty: data?.count === 0,
    sortedAggregatedRows: rows,
    totals: data?.totals ?? null,
    comparison: data?.comparison ?? null,
    unrated: useMemo(() => missing?.map(rate => rate.currency) ?? NO_RATES, [missing]),
    missing: missing ?? NO_GAPS,
    previousMissing: data?.previousMissing ?? NO_GAPS,
    selectedRow,
    drillDownRecords,
    drillLoading: selectedRow !== null && drill.isPending,
  };
}
