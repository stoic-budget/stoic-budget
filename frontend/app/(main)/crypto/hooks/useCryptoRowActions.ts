'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import {
  fromStatementTransaction,
  mapApiRecordToTransaction,
} from '@/app/components/transactions/helpers/transactionMapper';
import { useBulkUpdateCategory } from '@/app/components/transactions/hooks/useBulkUpdateCategory';
import type { Transaction } from '@/app/components/transactions/types';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import apiClient from '@/app/lib/api';
import { apiQueryDecoded, type ContractInput, checkContract } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';

/**
 * The whole transaction behind a row of the Crypto page, for the transaction
 * drawer: the page's own list carries only what its table shows.
 */
export function useCryptoTransactionDetails(transactionId: string | null) {
  const workspaceId = useWorkspaceId();
  const queryClient = useQueryClient();
  const record = useQuery({
    queryKey: queryKeys.transactionRecord({ workspaceId, transactionId: transactionId ?? '' }),
    queryFn: ({ signal }) =>
      apiQueryDecoded({
        url: `/transactions/${transactionId}`,
        signal,
        contract: 'TransactionRecord',
      }),
    enabled: Boolean(workspaceId && transactionId),
  });
  const categories = useQuery({
    queryKey: queryKeys.categories(workspaceId),
    queryFn: ({ signal }) =>
      apiQueryDecoded({ url: '/categories', signal, contract: 'CategoryList' }),
    staleTime: 5 * 60_000,
    enabled: Boolean(workspaceId && transactionId),
  });
  const bulkUpdateCategory = useBulkUpdateCategory();
  const transaction: Transaction | null = record.data
    ? mapApiRecordToTransaction(fromStatementTransaction(record.data))
    : null;
  return {
    transaction,
    categories: categories.data ?? [],
    setCategory: async (txId: string, categoryId: string) => {
      await bulkUpdateCategory.mutateAsync({ txIds: [txId], categoryId });
      await record.refetch();
    },
    /** After a delete, split or confirm in the drawer: the page's own list shows the row too. */
    refresh: () => queryClient.invalidateQueries({ queryKey: ['crypto'] }),
  };
}

/**
 * How many transfers would start counting, when naming refused to join a payee
 * whose rule counts its transfers before the person says whether to count them.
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

/** Names the counterparty address of a transfer; every transfer to or from it follows. */
export function useNameCryptoAddress() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      transactionId,
      name,
      countTransfers,
    }: {
      transactionId: string;
      name: string;
      /** The answer to "This address will start counting", once it was asked. */
      countTransfers?: boolean;
    }) => {
      const url = `/crypto/transactions/${transactionId}/address-name`;
      const response = await apiClient.put(url, {
        name,
        countTransfers,
      } satisfies ContractInput<'CryptoAddressNameBody'>);
      return checkContract('CryptoAddressNamed', response.data, url);
    },
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['crypto'] }),
        queryClient.invalidateQueries({ queryKey: ['transactions'] }),
      ]),
  });
}
