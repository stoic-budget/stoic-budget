'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import apiClient from '@/app/lib/api';
import { apiQueryDecoded, type ContractInput, checkContract } from '@/app/lib/query-fn-schema';

/** A coin search costs a call of CoinGecko's small free tier: an answer is kept for the session. */
const SEARCH_STALE_MS = 60 * 60 * 1000;

/**
 * The coins a ticker may mean: those carrying it, or with `name` the coins whose name matches,
 * whatever their ticker. Outside the `crypto` key prefix, so the page's refreshes never ask
 * CoinGecko again.
 */
export function useCoinCandidates(ticker: string | null, name: string | null) {
  const workspaceId = useWorkspaceId();
  return useQuery({
    queryKey: ['crypto-coin-search', workspaceId, ticker, name] as const,
    queryFn: ({ signal }) =>
      apiQueryDecoded({
        url: '/crypto/coins/search',
        params: {
          ticker: ticker ?? '',
          ...(name ? { name } : {}),
        } satisfies ContractInput<'CryptoCoinSearchQuery'>,
        signal,
        contract: 'CryptoCoinSearchResult',
      }),
    enabled: Boolean(workspaceId && ticker),
    staleTime: SEARCH_STALE_MS,
    gcTime: SEARCH_STALE_MS,
    retry: false,
  });
}

/** Picks the coin for a ticker; the rows that waited for it are booked by the backend. */
export function useChooseCoin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      ticker,
      coingeckoId,
      tickerDiffers,
    }: {
      ticker: string;
      coingeckoId: string;
      /** Only after the person confirmed that the coin's own ticker differs. */
      tickerDiffers?: true;
    }) => {
      const url = `/crypto/coins/${encodeURIComponent(ticker)}`;
      const response = await apiClient.put(url, {
        coingeckoId,
        ...(tickerDiffers ? { tickerDiffers } : {}),
      } satisfies ContractInput<'CryptoCoinChoiceBody'>);
      return checkContract('CryptoCoinChoice', response.data, url);
    },
    // Coins are part of net worth and the balance sheet.
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['crypto'] }),
        queryClient.invalidateQueries({ queryKey: ['net-worth'] }),
        queryClient.invalidateQueries({ queryKey: ['balance-sheet'] }),
      ]),
  });
}

/** The coin's real name and ticker, when the backend refused it for carrying another ticker. */
export function tickerMismatchOf(error: unknown): { name: string; symbol: string } | null {
  if (!isAxiosError(error)) return null;
  const body = error.response?.data as
    | { error?: { code?: string; params?: { name?: unknown; symbol?: unknown } } }
    | undefined;
  const params = body?.error?.params;
  return body?.error?.code === 'CRYPTO_COIN_TICKER_MISMATCH' &&
    typeof params?.name === 'string' &&
    typeof params?.symbol === 'string'
    ? { name: params.name, symbol: params.symbol }
    : null;
}
