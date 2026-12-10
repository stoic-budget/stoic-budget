'use client';

import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useCallback, useMemo, useState } from 'react';
import { parseMonthParam } from '@/app/(main)/dashboard/helpers/dashboard-url-state';
import { monthRange } from '@/app/components/dashboard/cash-flow-flow';
import { useViewPreference } from '@/app/components/transactions/hooks/useViewPreference';
import { useClearAsOf } from '@/app/hooks/useClearAsOf';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { apiQueryDecoded, type ContractInput } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';
import { presetRangeValues, QUICK_PERIOD_PRESETS } from '../report-period-presets';

export interface CashFlowCategory {
  id: string;
  name: string;
  /** Null when it holds spending in a currency with no rate (`incomplete`). */
  amount: number | null;
  previousAmount: number | null;
  children: Array<{
    id: string;
    name: string;
    amount: number | null;
    previousAmount: number | null;
  }>;
}

export interface CashFlowMapData {
  currency: string;
  period: { from: string; to: string };
  previousPeriod: { from: string; to: string } | null;
  includeTransfers: boolean;
  /** Whether refunds were taken off their category instead of counted as income. */
  netRefunds: boolean;
  /** Currencies left out of every figure because no rate was found for their day. */
  missingRates: string[];
  /** Each with the earliest day a manual rate must cover; the totals are null while any. */
  missing: Array<{ currency: string; firstDay: string }>;
  availableCategories: Array<{ id: string; name: string; parentId: string | null }>;
  income: { total: number | null; sources: Array<{ name: string; amount: number }> };
  expense: { total: number | null; categories: CashFlowCategory[] };
  transfers: number | null;
  net: number | null;
  previous: { income: number | null; expense: number | null; net: number | null } | null;
  sankey: {
    nodes: Array<{
      id: string;
      name: string;
      kind: 'source' | 'balance' | 'total' | 'category' | 'subcategory' | 'transfers' | 'saved';
    }>;
    links: Array<{ source: string; target: string; value: number }>;
  };
  treemap: Array<{
    id: string;
    name: string;
    icon: string | null;
    value: number;
    children: Array<{ id: string; name: string; icon: string | null; value: number }>;
  }>;
}

export interface CashFlowFilters {
  from: string;
  to: string;
  compare: boolean;
  /** The earlier window: the one just before, or the same dates last year. */
  compareTo: 'previous' | 'year';
  includeTransfers: boolean;
  /** Empty = every category. */
  categories: string[];
  /** `me`, `shared`, a membership id, or null for the whole household. */
  owner: string | null;
}

type SavedSwitches = Pick<CashFlowFilters, 'includeTransfers'>;

/**
 * The switch the page remembers: transfers on unless this person turned them off.
 */
export function readReportsView(saved: Readonly<Record<string, unknown>>): SavedSwitches {
  return {
    includeTransfers: typeof saved.includeTransfers === 'boolean' ? saved.includeTransfers : true,
  };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function useCashFlowMap() {
  const workspaceId = useWorkspaceId();
  const searchParams = useSearchParams();
  const view = useViewPreference('reports', readReportsView);
  const includeTransfers = view.state?.includeTransfers ?? true;
  const [local, setLocal] = useState<Omit<CashFlowFilters, keyof SavedSwitches>>(() => {
    // A link may name the period (`?from=&to=`, or a whole `?month=` as a category
    // link from the dashboard does); else the first preset.
    const linkedFrom = searchParams?.get('from') ?? '';
    const linkedTo = searchParams?.get('to') ?? '';
    const linkedMonth = searchParams?.get('month') ?? '';
    let [from, to] = presetRangeValues(QUICK_PERIOD_PRESETS[0]);
    if (DAY.test(linkedFrom) && DAY.test(linkedTo) && linkedFrom <= linkedTo) {
      [from, to] = [linkedFrom, linkedTo];
    } else if (parseMonthParam(linkedMonth)) {
      ({ from, to } = monthRange(linkedMonth));
    }
    return { from, to, compare: true, compareTo: 'previous', categories: [], owner: null };
  });
  const filters = useMemo<CashFlowFilters>(
    () => ({ ...local, includeTransfers }),
    [local, includeTransfers],
  );

  const params = useMemo(() => {
    return {
      dateFrom: filters.from,
      dateTo: filters.to,
      ...(filters.compare ? { compare: true } : {}),
      ...(filters.compare && filters.compareTo === 'year' ? { compareTo: 'year' as const } : {}),
      ...(filters.includeTransfers ? { includeTransfers: true } : {}),
      ...(filters.categories.length > 0 ? { categories: filters.categories.join(',') } : {}),
      ...(filters.owner ? { owner: filters.owner } : {}),
    } satisfies ContractInput<'CashFlowMapQuery'>;
  }, [filters]);

  const query = useQuery({
    queryKey: queryKeys.cashFlowMap({ workspaceId, params: JSON.stringify(params) }),
    queryFn: ({ signal }) =>
      apiQueryDecoded({ url: '/reports/cash-flow-map', params, signal, contract: 'CashFlowMap' }),
    enabled: Boolean(workspaceId),
    placeholderData: previous => previous,
  });

  const { save } = view;
  const clearAsOf = useClearAsOf();
  const update = useCallback(
    (patch: Partial<CashFlowFilters>) => {
      // Another period than the dashboard month a link opened the report on.
      if (patch.from !== undefined || patch.to !== undefined) clearAsOf();
      const { includeTransfers: nextIncludeTransfers, ...rest } = patch;
      // Saved per person and workspace, so leaving the page does not reset them.
      if (nextIncludeTransfers !== undefined) save({ includeTransfers: nextIncludeTransfers });
      setLocal(current => ({ ...current, ...rest }));
    },
    [save, clearAsOf],
  );

  const exportUrl = useMemo(() => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) search.set(key, String(value));
    search.set('format', 'csv');
    return `/reports/cash-flow-map?${search.toString()}`;
  }, [params]);

  return {
    data: query.data ?? null,
    isPending: query.isPending,
    isFetching: query.isFetching,
    error: query.error ? String(query.error) : null,
    filters,
    update,
    exportUrl,
  };
}
