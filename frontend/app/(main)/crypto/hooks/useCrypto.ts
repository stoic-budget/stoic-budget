'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import apiClient from '@/app/lib/api';
import type {
  CryptoGains,
  CryptoHistory,
  CryptoNetwork,
  CryptoSummary,
  CryptoSyncResult,
  CryptoTransaction,
  CryptoWallet,
  MissingRate,
  SupportedChainId,
} from '@/app/lib/contracts';
import { unwrapEnvelope } from '@/app/lib/query-fn';
import type { ContractInput } from '@/app/lib/query-fn-schema';
import { apiQueryDecoded, checkContract } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';
import { type CryptoError, connectRefusalMessage, resolveConnectError } from './connect-error';
import { useRefreshWhenFirstSyncEnds, walletsPollInterval } from './first-sync';

export type {
  ChainFamily,
  CryptoDisposal,
  CryptoGains,
  CryptoHistory,
  CryptoHolding,
  CryptoNetwork,
  CryptoSummary,
  CryptoTransaction,
  CryptoWallet,
  CryptoWalletBalance,
  CryptoWalletKind,
} from '@/app/lib/contracts';

export interface ExchangeImportResult {
  exchange: string;
  imported: number;
  skipped: number;
  walletId: string;
  missingRates?: readonly string[];
  missing?: MissingRate[];
}

export interface ManualHoldingInput {
  asset: string;
  amount: string;
  costPerUnit?: number;
}

export { addressFamily, isSupportedAddress } from './address-family';

interface UseCryptoState {
  wallets: CryptoWallet[];
  summary: CryptoSummary | null;
  transactions: CryptoTransaction[];
  networks: CryptoNetwork[];
  isPending: boolean;
  error: CryptoError;
  /** The server's own words when it refused a connect on the merits. */
  connectRefusal: string | null;
  busyWalletId: string | null;
  connecting: boolean;
  refetch: () => void;
  connectWallet: (
    address: string,
    label?: string,
    chainIds?: SupportedChainId[],
  ) => Promise<boolean>;
  syncWallet: (id: string) => void;
  /** Currencies the last sync left rows out for. */
  syncNotCounted?: readonly string[];
  syncMissing?: CryptoSyncResult['missing'];
  removeWallet: (id: string) => void;
  history: CryptoHistory | null;
  historyDays: CryptoHistoryDays;
  setHistoryDays: (days: CryptoHistoryDays) => void;
  savingHolding: boolean;
  saveHolding: (holding: ManualHoldingInput) => Promise<boolean>;
  removeHolding: (asset: string) => void;
  importing: boolean;
  importExchangeCsv: (file: File) => Promise<ExchangeImportResult | null>;
  gains: CryptoGains | null;
  gainsYear: number | null;
  setGainsYear: (year: number | null) => void;
}

/** Вложенные тернарники запрещены Biome — отсюда отдельный хелпер. */
function resolveBusyWalletId(
  sync: { isPending: boolean; variables?: string },
  remove: { isPending: boolean; variables?: string },
): string | null {
  if (sync.isPending) return sync.variables ?? null;
  if (remove.isPending) return remove.variables ?? null;
  return null;
}

/** The chart's periods: a month, a quarter, a year. */
export const CRYPTO_HISTORY_DAYS = [30, 90, 365] as const;
export type CryptoHistoryDays = (typeof CRYPTO_HISTORY_DAYS)[number];

export function useCrypto(): UseCryptoState {
  const workspaceId = useWorkspaceId();
  const queryClient = useQueryClient();

  const walletsQuery = useQuery({
    queryKey: queryKeys.cryptoWallets(workspaceId),
    queryFn: ({ signal }) =>
      apiQueryDecoded({ url: '/crypto/wallets', signal, contract: 'CryptoWalletList' }),
    enabled: Boolean(workspaceId),
    // A key is read in the background after it is connected: look again until its
    // first sync has either finished or recorded why it did not.
    refetchInterval: query => walletsPollInterval(query.state.data, Date.now()),
  });

  const summaryQuery = useQuery({
    queryKey: queryKeys.cryptoSummary(workspaceId),
    queryFn: ({ signal }) =>
      apiQueryDecoded({ url: '/crypto/summary', signal, contract: 'CryptoSummary' }),
    enabled: Boolean(workspaceId),
  });

  const transactionsQuery = useQuery({
    queryKey: queryKeys.cryptoTransactions(workspaceId),
    queryFn: ({ signal }) =>
      apiQueryDecoded({ url: '/crypto/transactions', signal, contract: 'CryptoTransactionList' }),
    enabled: Boolean(workspaceId),
  });

  // The period goes into the key under the shared prefix, so invalidating the
  // history still reaches every period.
  const [historyDays, setHistoryDays] = useState<CryptoHistoryDays>(90);
  const historyQuery = useQuery({
    queryKey: [...queryKeys.cryptoHistory(workspaceId), historyDays],
    queryFn: ({ signal }) =>
      apiQueryDecoded({
        url: `/crypto/history?days=${historyDays}`,
        signal,
        contract: 'CryptoHistory',
      }),
    // The line stays on screen while another period loads.
    placeholderData: previous => previous,
    enabled: Boolean(workspaceId),
  });

  // Год приходит в ключ запроса: смена года — другой запрос, а не ручная перезагрузка.
  const [gainsYear, setGainsYear] = useState<number | null>(null);
  const gainsQuery = useQuery({
    queryKey: queryKeys.cryptoGains(workspaceId, gainsYear),
    queryFn: ({ signal }) =>
      apiQueryDecoded({
        url: '/crypto/gains',
        params: gainsYear ? { year: gainsYear } : undefined,
        signal,
        contract: 'CryptoGains',
      }),
    enabled: Boolean(workspaceId),
  });

  // Список сетей статичен на сервере — один запрос на сессию.
  const networksQuery = useQuery({
    queryKey: queryKeys.cryptoNetworks(workspaceId),
    queryFn: ({ signal }) =>
      apiQueryDecoded({ url: '/crypto/networks', signal, contract: 'CryptoNetworkList' }),
    staleTime: Number.POSITIVE_INFINITY,
    enabled: Boolean(workspaceId),
  });

  // Общий префикс ключа: одна инвалидация сметает и кошельки, и сводку.
  const invalidateCrypto = useCallback((): Promise<void> => {
    // Coins are part of net worth and the balance sheet.
    void queryClient.invalidateQueries({ queryKey: ['net-worth'] });
    void queryClient.invalidateQueries({ queryKey: ['balance-sheet'] });
    return queryClient.invalidateQueries({ queryKey: ['crypto'] });
  }, [queryClient]);

  useRefreshWhenFirstSyncEnds(walletsQuery.data, invalidateCrypto);

  const connectMutation = useMutation({
    mutationFn: async (variables: {
      address: string;
      label?: string;
      chainIds?: SupportedChainId[];
    }) => {
      await apiClient.post('/crypto/wallets', {
        address: variables.address,
        chainIds: variables.chainIds,
        label: variables.label?.trim() ? variables.label.trim() : undefined,
      } satisfies ContractInput<'ConnectCryptoWalletBody'>);
    },
    onSuccess: invalidateCrypto,
  });

  const syncMutation = useMutation({
    mutationFn: async (id: string) => {
      const url = `/crypto/wallets/${id}/sync`;
      const response = await apiClient.post(url);
      return checkContract('CryptoSyncResult', unwrapEnvelope(response.data), url);
    },
    onSuccess: invalidateCrypto,
  });

  const removeMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiClient.delete(`/crypto/wallets/${id}`);
    },
    onSuccess: invalidateCrypto,
  });

  const importMutation = useMutation({
    mutationFn: async (file: File): Promise<ExchangeImportResult> => {
      const form = new FormData();
      form.append('file', file);
      const response = await apiClient.post('/crypto/import', form);
      return checkContract('ExchangeImportResult', unwrapEnvelope(response.data), '/crypto/import');
    },
    onSuccess: invalidateCrypto,
  });

  const saveHoldingMutation = useMutation({
    mutationFn: async (holding: ManualHoldingInput) => {
      await apiClient.post(
        '/crypto/holdings',
        holding satisfies ContractInput<'ManualHoldingBody'>,
      );
    },
    onSuccess: invalidateCrypto,
  });

  const removeHoldingMutation = useMutation({
    mutationFn: async (asset: string) => {
      await apiClient.delete(`/crypto/holdings/${asset}`);
    },
    onSuccess: invalidateCrypto,
  });

  const connectWallet = useCallback(
    async (address: string, label?: string, chainIds?: SupportedChainId[]): Promise<boolean> => {
      return await connectMutation
        .mutateAsync({ address, label, chainIds })
        .then(() => true)
        .catch(() => false);
    },
    [connectMutation.mutateAsync],
  );

  const syncWallet = useCallback(
    (id: string): void => {
      syncMutation.mutate(id);
    },
    [syncMutation.mutate],
  );

  const removeWallet = useCallback(
    (id: string): void => {
      removeMutation.mutate(id);
    },
    [removeMutation.mutate],
  );

  const saveHolding = useCallback(
    async (holding: ManualHoldingInput): Promise<boolean> => {
      return await saveHoldingMutation
        .mutateAsync(holding)
        .then(() => true)
        .catch(() => false);
    },
    [saveHoldingMutation.mutateAsync],
  );

  const importExchangeCsv = useCallback(
    async (file: File): Promise<ExchangeImportResult | null> => {
      return await importMutation
        .mutateAsync(file)
        .then(result => result)
        .catch(() => null);
    },
    [importMutation.mutateAsync],
  );

  const removeHolding = useCallback(
    (asset: string): void => {
      removeHoldingMutation.mutate(asset);
    },
    [removeHoldingMutation.mutate],
  );

  // «Повторить» снимает и ошибку упавшего синка/удаления: иначе плашка висела бы
  // над уже перезагруженными данными.
  const refetch = useCallback((): void => {
    syncMutation.reset();
    removeMutation.reset();
    void walletsQuery.refetch();
    void summaryQuery.refetch();
    void transactionsQuery.refetch();
    void historyQuery.refetch();
  }, [
    syncMutation.reset,
    removeMutation.reset,
    walletsQuery.refetch,
    summaryQuery.refetch,
    transactionsQuery.refetch,
    historyQuery.refetch,
  ]);

  const loadFailed = walletsQuery.isError || summaryQuery.isError;
  const mutationFailed = syncMutation.isError || removeMutation.isError;

  return {
    wallets: walletsQuery.data ?? [],
    summary: summaryQuery.data ?? null,
    transactions: transactionsQuery.data ?? [],
    networks: networksQuery.data ?? [],
    isPending: walletsQuery.isPending || summaryQuery.isPending,
    error:
      resolveConnectError(connectMutation.error) ??
      (loadFailed || mutationFailed ? 'failed' : null),
    connectRefusal: connectRefusalMessage(connectMutation.error),
    busyWalletId: resolveBusyWalletId(syncMutation, removeMutation),
    connecting: connectMutation.isPending,
    refetch,
    connectWallet,
    syncWallet,
    syncNotCounted: syncMutation.data?.missingRates,
    syncMissing: syncMutation.data?.missing,
    removeWallet,
    history: historyQuery.data ?? null,
    historyDays,
    setHistoryDays,
    savingHolding: saveHoldingMutation.isPending,
    saveHolding,
    removeHolding,
    importing: importMutation.isPending,
    importExchangeCsv,
    gains: gainsQuery.data ?? null,
    gainsYear,
    setGainsYear,
  };
}
