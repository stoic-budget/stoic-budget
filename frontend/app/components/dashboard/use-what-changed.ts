import { useQuery } from '@tanstack/react-query';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { apiQueryDecoded } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';

/** The categories furthest above and below their usual month, for the Overview card. */
export function useWhatChanged() {
  const workspaceId = useWorkspaceId();
  return useQuery({
    queryKey: queryKeys.whatChanged(workspaceId),
    queryFn: ({ signal }) =>
      apiQueryDecoded({ url: '/categories/what-changed', signal, contract: 'WhatChanged' }),
    enabled: Boolean(workspaceId),
    staleTime: 5 * 60_000,
    retry: false,
  });
}
