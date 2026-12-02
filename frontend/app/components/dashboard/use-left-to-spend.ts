'use client';

import { useQuery } from '@tanstack/react-query';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { apiQueryDecoded, type ContractType } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';

export type LeftToSpend = ContractType<'LeftToSpend'>;

/**
 * What every budget still allows in a `YYYY-MM` month, counted on the server:
 * weekly, quarterly and yearly budgets by their days in the month, each row
 * spent once (#658). Null once loaded when it could not be had: the tile then
 * shows what was spent.
 */
export function useLeftToSpend(month: string): { left: LeftToSpend | null; loaded: boolean } {
  const workspaceId = useWorkspaceId();
  const { data, isPending } = useQuery({
    queryKey: queryKeys.leftToSpend(workspaceId, month),
    queryFn: ({ signal }) =>
      apiQueryDecoded({
        url: '/budgets/left-to-spend',
        params: { month },
        signal,
        contract: 'LeftToSpend',
      }),
    enabled: Boolean(workspaceId),
  });
  return { left: data ?? null, loaded: !isPending };
}
