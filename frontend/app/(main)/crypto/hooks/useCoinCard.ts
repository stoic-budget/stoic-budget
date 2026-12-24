'use client';

import { useQuery } from '@tanstack/react-query';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { apiQueryDecoded, type ContractInput } from '@/app/lib/query-fn-schema';

export type { CryptoCoinDetail, CryptoCoinPlace } from '@/app/lib/contracts';

/** As many of the coin's transfers as the list answers at most. */
const TRANSFERS_LIMIT = 100;

/**
 * One coin's card and its transfers, asked only while the card is open: the card is the one
 * read that may ask CoinGecko for a year of prices. Under the `crypto` prefix, so whatever
 * refreshes the page (an edited transfer, a chosen coin) refreshes the card too.
 */
export function useCoinCard(asset: string | null, open: boolean) {
  const workspaceId = useWorkspaceId();
  // Closed, the last coin's answer stays shown while the drawer slides away, and is not asked again.
  const ready = Boolean(workspaceId && asset && open);
  const detail = useQuery({
    queryKey: ['crypto', 'coin', workspaceId, asset] as const,
    queryFn: ({ signal }) =>
      apiQueryDecoded({
        url: `/crypto/holdings/${encodeURIComponent(asset ?? '')}`,
        signal,
        contract: 'CryptoCoinDetail',
      }),
    enabled: ready,
    retry: false,
  });
  const transfers = useQuery({
    queryKey: ['crypto', 'coin-transactions', workspaceId, asset] as const,
    queryFn: ({ signal }) =>
      apiQueryDecoded({
        url: '/crypto/transactions',
        params: {
          asset: asset ?? '',
          limit: TRANSFERS_LIMIT,
        } satisfies ContractInput<'CryptoTransactionsQuery'>,
        signal,
        contract: 'CryptoTransactionList',
      }),
    enabled: ready,
  });
  return {
    detail: detail.data ?? null,
    transfers: transfers.data ?? [],
    isPending: ready && detail.isPending,
    failed: detail.isError,
    // The list loads and fails on its own: an empty list is never a failed one.
    transfersPending: ready && transfers.isPending,
    transfersFailed: transfers.isError,
    // A full answer may have more behind it: the card says only the newest are shown.
    transfersCutAt: transfers.data?.length === TRANSFERS_LIMIT ? TRANSFERS_LIMIT : null,
    refetch: () => void detail.refetch(),
    refetchTransfers: () => void transfers.refetch(),
  };
}
