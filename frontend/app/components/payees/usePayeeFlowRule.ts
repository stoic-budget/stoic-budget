'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import apiClient from '@/app/lib/api';
import { invalidateFinancialData } from '@/app/lib/invalidate-document-lists';
import { getQueryClient } from '@/app/lib/query-client';
import { apiQueryDecoded, type ContractInput, checkContract } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';

const urlOf = (payeeId: string) => `/payees/${payeeId}/counts-as-flow`;

/** Whether every transfer with this address counts, and how many rows turning it over would change. */
export function usePayeeFlowRule(payeeId: string | null) {
  const workspaceId = useWorkspaceId();
  return useQuery({
    queryKey: queryKeys.payeeFlowRule(workspaceId, payeeId ?? ''),
    queryFn: ({ signal }) =>
      apiQueryDecoded({ url: urlOf(payeeId ?? ''), signal, contract: 'PayeeFlowRule' }),
    enabled: Boolean(workspaceId && payeeId),
  });
}

/**
 * Turns the rule on or off; the server carries it onto the address's rows at
 * once, so every figure built from transactions is refreshed, the Crypto page
 * too (its rows carry the tick).
 */
export function useSetPayeeFlowRule() {
  return useMutation({
    mutationFn: async ({ payeeId, countsAsFlow }: { payeeId: string; countsAsFlow: boolean }) => {
      const response = await apiClient.put(urlOf(payeeId), {
        countsAsFlow,
      } satisfies ContractInput<'SetPayeeFlowRuleBody'>);
      return checkContract('PayeeChangeResult', response.data, urlOf(':id'));
    },
    onSuccess: () => {
      invalidateFinancialData();
      void getQueryClient().invalidateQueries({ queryKey: ['crypto'] });
    },
  });
}
