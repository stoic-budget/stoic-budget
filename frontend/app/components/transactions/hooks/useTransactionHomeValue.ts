'use client';

import { useQuery } from '@tanstack/react-query';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { apiQueryDecoded, type ContractType } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';

export type HomeValue = NonNullable<ContractType<'TransactionHomeValue'>['value']>;

/**
 * What a foreign-currency row is worth in the workspace currency at its day's rate, as the totals
 * count it; null for a row in the workspace currency, and while it loads.
 */
export function useTransactionHomeValue(transactionId: string): HomeValue | null {
  const workspaceId = useWorkspaceId();
  const { data } = useQuery({
    queryKey: queryKeys.transactionHomeValue(workspaceId, transactionId),
    queryFn: ({ signal }) =>
      apiQueryDecoded({
        url: `/transactions/${transactionId}/home-value`,
        signal,
        contract: 'TransactionHomeValue',
      }),
    enabled: Boolean(workspaceId),
  });
  return data?.value ?? null;
}
