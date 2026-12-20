'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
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

/**
 * How many past transfers would start counting (perhaps 0), when naming an
 * address, or moving one of its rows, into a payee whose rule counts its
 * transfers was refused unconfirmed.
 */
export function startsCountingOf(error: unknown): number | null {
  if (!isAxiosError(error)) {
    return null;
  }
  const body = error.response?.data as
    | { error?: { code?: string; params?: { count?: unknown } } }
    | undefined;
  const count = body?.error?.params?.count;
  return body?.error?.code === 'CRYPTO_ADDRESS_STARTS_COUNTING' && typeof count === 'number'
    ? count
    : null;
}
