'use client';

import { useQuery } from '@tanstack/react-query';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import type { RecentManualEntry, WalletItem } from '@/app/lib/contracts';
import { apiQueryDecoded } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';

const NONE: never[] = [];

/**
 * The person's latest hand-made expenses (five at most) and their accounts,
 * read while the form is open; each opening asks again, so an entry saved a
 * moment ago is already there.
 */
export function useRecentManualEntries(open: boolean): {
  entries: readonly RecentManualEntry[];
  accounts: readonly WalletItem[];
} {
  const workspaceId = useWorkspaceId();
  const ready = open && Boolean(workspaceId);
  const entries = useQuery({
    queryKey: queryKeys.recentManualEntries(workspaceId),
    queryFn: ({ signal }) =>
      apiQueryDecoded({
        url: '/statements/manual-expense/recent',
        signal,
        contract: 'RecentManualEntries',
      }),
    enabled: ready,
    staleTime: 0,
  });
  const accounts = useQuery({
    queryKey: queryKeys.wallets(workspaceId),
    queryFn: ({ signal }) => apiQueryDecoded({ url: '/wallets', signal, contract: 'WalletList' }),
    enabled: ready && (entries.data?.length ?? 0) > 0,
  });
  return { entries: entries.data ?? NONE, accounts: accounts.data ?? NONE };
}
