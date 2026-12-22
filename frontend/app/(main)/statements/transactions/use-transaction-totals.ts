import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { usePayPeriods } from '@/app/hooks/usePayPeriods';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { apiQueryDecoded, type ContractInput } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';
import { monthBounds, type Period } from './all-transactions';
import { filtersToQuery, type TransactionFilters } from './transaction-filters';

/**
 * Rows and totals of the whole filter (every page, not the one on screen), or
 * of the ticked rows when `ids` is given. Under the ['transactions'] prefix, so
 * an edit anywhere refreshes it.
 */
export function useTransactionTotals(options: {
  period: Period;
  filters: TransactionFilters;
  ids?: readonly string[];
  enabled: boolean;
}) {
  const workspaceId = useWorkspaceId();
  const { period, filters, ids } = options;
  // The workspace's month, as the list beside it is bounded.
  const payPeriod = usePayPeriods().context;
  const bounds: { from?: string; to?: string } =
    period.kind === 'month' ? monthBounds(period.month, payPeriod) : {};
  const params = {
    startDate: bounds.from,
    endDate: bounds.to,
    ...filtersToQuery(filters),
    ids: ids ? [...ids].sort().join(',') : undefined,
  } satisfies ContractInput<'TransactionTotalsQuery'>;
  return useQuery({
    queryKey: queryKeys.transactions({ workspaceId, params: { view: 'totals', ...params } }),
    queryFn: ({ signal }) =>
      apiQueryDecoded({
        url: '/transactions/totals',
        params,
        signal,
        contract: 'TransactionTotals',
      }),
    // A filter keeps its last figures while the next load; a selection must not show the old
    // selection's money next to the new count.
    placeholderData: ids ? undefined : keepPreviousData,
    enabled: options.enabled && Boolean(workspaceId),
  });
}
