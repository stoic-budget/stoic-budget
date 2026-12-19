import { useQuery } from '@tanstack/react-query';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { apiQueryDecoded } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';

/** The accounts of the open workspace, for the Account filter. Shares the Accounts page cache. */
export function useAccountOptions() {
  const workspaceId = useWorkspaceId();
  const accounts = useQuery({
    queryKey: queryKeys.wallets(workspaceId),
    queryFn: ({ signal }) => apiQueryDecoded({ url: '/wallets', signal, contract: 'WalletList' }),
    enabled: Boolean(workspaceId),
  });
  return (accounts.data ?? []).map(account => ({ id: account.id, name: account.name }));
}
