'use client';

import { type QueryKey, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { receiptDocumentsApi } from '@/app/lib/api';
import { queryKeys } from '@/app/lib/query-keys';
import type { ReceiptDocument } from '../receipt-document-mapping';

const POLL_INTERVAL_MS = 30_000;

/** How many receipts there are and which is newest, as one string to compare. */
const stamp = (total: number, newest?: ReceiptDocument & { updatedAt?: string }): string =>
  `${total}|${newest?.id ?? ''}|${newest?.updatedAt ?? ''}`;

/**
 * Notices receipts that arrive by e-mail or bot (an upload refreshes the list
 * itself). Twice a minute it asks for the newest receipt and the total, and
 * only when they differ from the list on screen is the whole list read again.
 */
export function useReceiptArrivals({
  workspaceId,
  params,
  enabled,
  listKey,
  refetch,
}: {
  workspaceId: string | null;
  params: Record<string, unknown>;
  enabled: boolean;
  listKey: QueryKey;
  refetch: (options: { cancelRefetch: boolean }) => unknown;
}): void {
  const queryClient = useQueryClient();
  const newest = useQuery({
    queryKey: queryKeys.receiptDocuments({
      workspaceId,
      params: { ...params, newestOnly: true },
    }),
    queryFn: async () => {
      const response = await receiptDocumentsApi.listReceipts({ ...params, limit: 1, offset: 0 });
      return stamp(Number(response.data?.total), response.data?.receipts?.[0]);
    },
    enabled,
    refetchInterval: POLL_INTERVAL_MS,
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: compared once per answer; the key and refetch are new on every render.
  useEffect(() => {
    const list = queryClient.getQueryData<ReceiptDocument[]>(listKey);
    if (list && newest.data && newest.data !== stamp(list.length, list[0])) {
      void refetch({ cancelRefetch: false });
    }
  }, [newest.dataUpdatedAt]);
}
