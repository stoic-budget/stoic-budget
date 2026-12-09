'use client';

import { type UseQueryResult, useQuery } from '@tanstack/react-query';
import { formatMonthParam } from '@/app/(main)/dashboard/helpers/dashboard-url-state';
import { useAnalyticsPeriod } from '@/app/(main)/statements/components/analytics/flow/analytics-period';
import { monthRange } from '@/app/(main)/statements/components/analytics/flow/useSpendFlow';
import { usePayPeriods } from '@/app/hooks/usePayPeriods';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import type { TopLeaderboard } from '@/app/lib/contracts';
import { periodBounds } from '@/app/lib/contracts/workspaces/pay-period';
import { apiQueryDecoded, type ContractInput } from '@/app/lib/query-fn-schema';

export type TopGroupBy = ContractInput<'TopLeaderboardQuery'>['groupBy'];

/**
 * The days a Top table covers: the page's period, else the workspace's own month (a pay period
 * when its month starts on another day than the 1st), else the calendar month.
 */
export function useTopRange(month: Date): { dateFrom: string; dateTo: string } {
  const period = useAnalyticsPeriod();
  const { context } = usePayPeriods();
  if (period) {
    return { dateFrom: period.from, dateTo: period.to };
  }
  if (context) {
    const bounds = periodBounds(context, formatMonthParam(month));
    return { dateFrom: bounds.from, dateTo: bounds.to };
  }
  return monthRange(month);
}

/**
 * The rows, totals and change of one Top table, summed by the server: the rows the reports count,
 * each at its own day's rate. With a `rowId` the answer also lists that row's operations.
 */
export function useTopLeaderboard(
  groupBy: TopGroupBy,
  type: 'expense' | 'income',
  month: Date,
  rowId?: string | null,
): UseQueryResult<TopLeaderboard> {
  const workspaceId = useWorkspaceId();
  const range = useTopRange(month);
  const params = {
    groupBy,
    type,
    ...range,
    ...(rowId ? { rowId } : {}),
  } satisfies ContractInput<'TopLeaderboardQuery'>;
  return useQuery({
    // By tag the key sits under the tags prefix: a tag saved or attached anywhere refreshes it.
    queryKey:
      groupBy === 'tag'
        ? (['tags', workspaceId, 'top-leaderboard', params] as const)
        : (['reports', 'top-leaderboard', workspaceId, params] as const),
    queryFn: ({ signal }) =>
      apiQueryDecoded({
        url: '/reports/top-leaderboard',
        params,
        signal,
        contract: 'TopLeaderboard',
      }),
    enabled: Boolean(workspaceId) && rowId !== null,
    // The same table of the same workspace stays on screen while the next one loads.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey.includes(workspaceId) ? previous : undefined,
  });
}
