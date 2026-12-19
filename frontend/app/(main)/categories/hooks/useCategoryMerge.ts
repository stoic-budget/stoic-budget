'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import apiClient from '@/app/lib/api';
import { apiQueryDecoded, type ContractInput, checkContract } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';

/** What merging `sourceId` into `intoId` would move, asked before anything does. */
export function useCategoryMergePreview(sourceId: string | null, intoId: string) {
  const workspaceId = useWorkspaceId();
  return useQuery({
    queryKey: [...queryKeys.categories(workspaceId), 'merge-preview', sourceId, intoId],
    queryFn: ({ signal }) =>
      apiQueryDecoded({
        url: `/categories/${sourceId}/merge-preview?intoId=${intoId}`,
        signal,
        contract: 'CategoryMergePreview',
      }),
    enabled: Boolean(sourceId && intoId && workspaceId),
    staleTime: 0,
  });
}

/** Merges the category into another, then refreshes everything that pointed at it. */
export function useMergeCategory() {
  const workspaceId = useWorkspaceId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { sourceId: string } & ContractInput<'MergeCategoryBody'>) => {
      const { sourceId, ...body } = input;
      const response = await apiClient.post(`/categories/${sourceId}/merge`, body);
      return checkContract('CategoryMergeResult', response.data, `/categories/${sourceId}/merge`);
    },
    onSuccess: async () => {
      // Rows, budgets, rules and every report read the category: all of it is stale.
      await queryClient.invalidateQueries({
        predicate: query => query.queryKey.includes(workspaceId),
      });
    },
  });
}
