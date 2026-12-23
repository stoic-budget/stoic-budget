'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import toast from 'react-hot-toast';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { useIntlayer } from '@/app/i18n';
import apiClient from '@/app/lib/api';
import { invalidateDocumentLists } from '@/app/lib/invalidate-document-lists';
import { apiQueryDecoded, type ContractInput } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';
import { TagPicker } from './TagPicker';

type TagRow = { id: string; name: string; color: string | null };

/**
 * Wires a TagPicker to one record's tags. The chips show the new set at once;
 * each save sends the whole set, so saves of one record run in turn. After the
 * last one every list that shows tags is asked again (the Tag column, the usage
 * counts), which also brings back the server's set when that save failed.
 */
function useRecordTags(
  queryKey: readonly unknown[],
  load: (signal: AbortSignal) => Promise<readonly TagRow[]>,
  save: (tagIds: string[]) => Promise<unknown>,
) {
  const t = useIntlayer('tagsPage');
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey, queryFn: ({ signal }) => load(signal) });
  const isOnlySave = () => queryClient.isMutating({ mutationKey: queryKey }) === 1;
  // The last set the server is known to hold: what a failed save falls back to.
  const saved = useRef<readonly TagRow[] | undefined>(undefined);

  const { mutate } = useMutation({
    mutationKey: queryKey,
    scope: { id: queryKey.join(':') },
    // Offline a save fails and says so, instead of waiting under a ticked tag.
    networkMode: 'always',
    mutationFn: (next: TagRow[]) => save(next.map(tag => tag.id)),
    onMutate: async next => {
      const first = isOnlySave();
      // A read still on its way would put the old set back.
      await queryClient.cancelQueries({ queryKey, exact: true });
      if (first) {
        saved.current = queryClient.getQueryData<readonly TagRow[]>(queryKey);
      }
      queryClient.setQueryData<readonly TagRow[]>(queryKey, next);
    },
    onSuccess: (_answer, next) => {
      saved.current = next;
    },
    onError: error => {
      console.error('Failed to update tags:', error);
      toast.error(t.picker.saveFailed.value);
      if (isOnlySave()) {
        queryClient.setQueryData(queryKey, saved.current);
      }
    },
    onSettled: () => {
      if (isOnlySave()) {
        invalidateDocumentLists();
      }
    },
  });

  return { tags: query.data ?? [], loading: query.isPending, change: mutate };
}

/** The tags of a receipt (`GET/PUT /receipts/:id/tags`). */
export function ReceiptTagsField({ receiptId }: { receiptId: string }) {
  const workspaceId = useWorkspaceId();
  const { tags, loading, change } = useRecordTags(
    queryKeys.receiptTags(workspaceId, receiptId),
    signal =>
      apiQueryDecoded({ url: `/receipts/${receiptId}/tags`, signal, contract: 'StorageTagList' }),
    tagIds =>
      apiClient.put(`/receipts/${receiptId}/tags`, {
        tagIds,
      } satisfies ContractInput<'SetReceiptTagsBody'>),
  );
  return <TagPicker value={tags} onChange={next => change(next)} disabled={loading} />;
}

/** The tags of a statement (read from `GET /storage/files/:id`, saved with PATCH `/tags`). */
export function StatementTagsField({ statementId }: { statementId: string }) {
  const workspaceId = useWorkspaceId();
  const { tags, loading, change } = useRecordTags(
    queryKeys.statementTags(workspaceId, statementId),
    async signal =>
      (
        await apiQueryDecoded({
          url: `/storage/files/${statementId}`,
          signal,
          contract: 'StorageFileDetails',
        })
      ).tags,
    tagIds =>
      apiClient.patch(`/storage/files/${statementId}/tags`, {
        tagIds,
      } satisfies ContractInput<'UpdateFileTagsBody'>),
  );
  return <TagPicker value={tags} onChange={next => change(next)} disabled={loading} />;
}
