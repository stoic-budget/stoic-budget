'use client';

import { useQuery } from '@tanstack/react-query';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import type { PayableDirection } from '@/app/lib/payables-api';
import { apiQueryDecoded } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';

/**
 * What a cash payment of a bill can name: the active accounts, those in its currency first (a bank
 * may have converted the money, so the others are offered too), and the categories of its side.
 */
export function useCashPaymentOptions({
  currency,
  direction,
  enabled = true,
}: {
  currency: string;
  direction: PayableDirection;
  enabled?: boolean;
}) {
  const workspaceId = useWorkspaceId();
  const categoryType = direction === 'receivable' ? 'income' : 'expense';

  const wallets = useQuery({
    queryKey: queryKeys.wallets(workspaceId),
    queryFn: ({ signal }) => apiQueryDecoded({ url: '/wallets', signal, contract: 'WalletList' }),
    enabled: enabled && Boolean(workspaceId),
  });
  const categories = useQuery({
    queryKey: queryKeys.categories(workspaceId),
    queryFn: ({ signal }) =>
      apiQueryDecoded({ url: '/categories', signal, contract: 'CategoryList' }),
    enabled: enabled && Boolean(workspaceId),
  });

  const active = (wallets.data ?? []).filter(wallet => wallet.isActive !== false);
  const own = active.filter(wallet => wallet.currency.toUpperCase() === currency.toUpperCase());

  return {
    /** Closed accounts too: a payment may already stand on one. */
    allWallets: wallets.data ?? [],
    wallets: [...own, ...active.filter(wallet => !own.includes(wallet))],
    /** Preselected: only an account that needs no second amount. */
    defaultWalletId: own[0]?.id,
    walletsLoading: wallets.isPending,
    categories: (categories.data ?? []).filter(category => category.type === categoryType),
  };
}
