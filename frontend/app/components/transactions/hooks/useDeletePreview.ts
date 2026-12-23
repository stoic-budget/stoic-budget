'use client';

import { useQuery } from '@tanstack/react-query';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { apiQueryDecoded, type ContractType } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';

export type DeletePreview = ContractType<'TransactionDeletePreview'>;
export type PairLegOnDelete = DeletePreview['released'][number];

/**
 * What deleting the row does to the other legs of its pair, asked while the
 * delete is being confirmed (`enabled`) and fresh each time: a link made since
 * changes the answer. `loading` until it is known; `failed` when it could not be asked.
 */
export function useDeletePreview(
  transactionId: string,
  enabled: boolean,
): { preview: DeletePreview | null; loading: boolean; failed: boolean } {
  const workspaceId = useWorkspaceId();
  const { data, isLoading, isError } = useQuery({
    queryKey: queryKeys.transactionDeletePreview(workspaceId, transactionId),
    queryFn: ({ signal }) =>
      apiQueryDecoded({
        url: `/transactions/${transactionId}/delete-preview`,
        signal,
        contract: 'TransactionDeletePreview',
      }),
    enabled: enabled && Boolean(workspaceId),
    gcTime: 0,
  });
  return { preview: data ?? null, loading: isLoading, failed: isError };
}
