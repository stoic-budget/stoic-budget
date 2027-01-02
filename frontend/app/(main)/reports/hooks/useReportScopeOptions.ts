'use client';

import { useQuery } from '@tanstack/react-query';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { apiQueryDecoded } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';

/**
 * The accounts and categories a report can be narrowed to. Either list may fail
 * on its own (no permission): the other still fills.
 */
export function useReportScopeOptions() {
  const workspaceId = useWorkspaceId();
  // Under the list prefixes, so a category created from the picker shows up.
  const wallets = useQuery({
    queryKey: [...queryKeys.wallets(workspaceId), 'report-scope'],
    queryFn: ({ signal }) => apiQueryDecoded({ url: '/wallets', signal, contract: 'WalletList' }),
    enabled: Boolean(workspaceId),
  });
  const categories = useQuery({
    queryKey: [...queryKeys.categories(workspaceId), 'report-scope'],
    queryFn: ({ signal }) =>
      apiQueryDecoded({ url: '/categories', signal, contract: 'CategoryList' }),
    enabled: Boolean(workspaceId),
  });
  return {
    wallets: wallets.data ?? [],
    categories: categories.data ?? [],
    refreshCategories: () => void categories.refetch(),
  };
}
