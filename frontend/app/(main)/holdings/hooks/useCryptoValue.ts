'use client';

import { useQuery } from '@tanstack/react-query';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { apiQueryDecoded } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';

/** What the crypto page says the coins are worth, in the workspace currency; null while unknown. */
export function useCryptoValue() {
  const workspaceId = useWorkspaceId();
  const query = useQuery({
    queryKey: queryKeys.cryptoSummary(workspaceId),
    queryFn: ({ signal }) =>
      apiQueryDecoded({ url: '/crypto/summary', signal, contract: 'CryptoSummary' }),
    enabled: Boolean(workspaceId),
  });

  return {
    isPending: query.isPending,
    value: query.data?.portfolioValue ?? null,
    /** Coins held but outside `value`, having no price. */
    unpriced: query.data?.unpriced.map(item => item.asset) ?? [],
  };
}
