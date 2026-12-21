import { useQuery } from '@tanstack/react-query';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import type { WalletItem, WalletSummary } from '@/app/lib/contracts';
import { apiQueryDecoded } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';

/**
 * The accounts behind an opened balances group and, for cash, the money no account holds.
 * Same cache as the accounts page; nothing is asked until the group is opened.
 */
export function useGroupAccounts({ accounts, outside }: { accounts: boolean; outside: boolean }): {
  wallets: WalletItem[] | undefined;
  summary: WalletSummary | undefined;
} {
  const workspaceId = useWorkspaceId();
  const { data: wallets } = useQuery({
    queryKey: queryKeys.wallets(workspaceId),
    queryFn: ({ signal }) => apiQueryDecoded({ url: '/wallets', signal, contract: 'WalletList' }),
    enabled: accounts && Boolean(workspaceId),
  });
  const { data: summary } = useQuery({
    queryKey: queryKeys.walletsSummary(workspaceId),
    queryFn: ({ signal }) =>
      apiQueryDecoded({ url: '/wallets/summary', signal, contract: 'WalletSummary' }),
    enabled: outside && Boolean(workspaceId),
  });
  return { wallets, summary };
}
