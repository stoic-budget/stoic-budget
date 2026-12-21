'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import apiClient from '@/app/lib/api';
import { getApiErrorMessage } from '@/app/lib/api-error';
import type { WalletItem, WalletType } from '@/app/lib/contracts';
import { invalidateFinancialData } from '@/app/lib/invalidate-document-lists';
import { apiQueryDecoded, type ContractInput, checkContract } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';
import { moneyText } from '@/app/lib/typed-money';
import { countsInNetWorth, isDebtType } from '../account-types';
import { parseCreditLimit } from '../credit-limit';
import { parseOpeningBalance } from '../opening-balance';

export type Account = WalletItem;

export interface AccountForm {
  type: WalletType;
  name: string;
  bankName: string;
  accountNumber: string;
  currency: string;
  /**
   * As the person types it: for a debt, how much is owed (positive). The API
   * keeps a debt below zero, so the sign flips on the way in and out.
   */
  openingBalance: string;
  ownerMemberId: string | null;
  /** New transactions are born hidden from the other members; only with an owner. */
  keepPrivate: boolean;
  /** Whether the account counts in net worth; it counts everywhere else either way. */
  includeInNetWorth: boolean;
  /** A credit card's limit as typed; empty means none. Sent only for a card. */
  creditLimit: string;
  /** What an existing account's form was prefilled with. */
  stored?: Pick<AccountForm, 'type' | 'currency' | 'openingBalance' | 'creditLimit'>;
  /** Statements to move into a new account (creating one from found statements). */
  statementIds?: string[];
}

export const emptyAccountForm = (currency: string): AccountForm => ({
  type: 'checking',
  name: '',
  bankName: '',
  accountNumber: '',
  currency,
  openingBalance: '',
  ownerMemberId: null,
  keepPrivate: false,
  includeInNetWorth: true,
  creditLimit: '',
});

export function accountToForm(account: Account): AccountForm {
  const opening = Number(account.initialBalance) || 0;
  const prefilled = {
    type: account.type,
    currency: account.currency,
    openingBalance:
      opening === 0
        ? ''
        : moneyText(isDebtType(account.type) ? -opening : opening, account.currency),
    creditLimit: account.creditLimit === null ? '' : String(Number(account.creditLimit)),
  };
  return {
    ...prefilled,
    stored: prefilled,
    name: account.name,
    bankName: account.bankName ?? '',
    accountNumber: account.accountNumber ?? '',
    ownerMemberId: account.ownerMemberId,
    keepPrivate: account.keepPrivate,
    includeInNetWorth: countsInNetWorth(account),
  };
}

/**
 * A prefilled figure nobody touched is the stored one, even where it is finer than the
 * currency (a yen balance of 1500.5): it is not read again, nor sent back to be rewritten.
 */
function untouched(form: AccountForm, field: 'openingBalance' | 'creditLimit'): boolean {
  const { stored } = form;
  return (
    stored !== undefined &&
    form[field] === stored[field] &&
    form.currency === stored.currency &&
    // The same text means another number once the account turns into a debt, or out of one.
    isDebtType(form.type) === isDebtType(stored.type)
  );
}

export const openingRefused = (form: AccountForm): boolean =>
  !untouched(form, 'openingBalance') &&
  parseOpeningBalance(form.openingBalance, form.currency) === 'invalid';

export const limitRefused = (form: AccountForm): boolean =>
  !untouched(form, 'creditLimit') &&
  parseCreditLimit(form.creditLimit, form.currency) === 'invalid';

export function toPayload(form: AccountForm) {
  // The form refuses to save an invalid amount or limit, so 'invalid' never gets here.
  const opening = parseOpeningBalance(form.openingBalance, form.currency);
  const typed = opening === 'invalid' ? 0 : opening;
  const limit = parseCreditLimit(form.creditLimit, form.currency);
  return {
    type: form.type,
    name: form.name.trim(),
    bankName: form.bankName.trim() || null,
    accountNumber: form.accountNumber.trim() || null,
    // Empty means the workspace's own currency, which the server fills in.
    currency: form.currency || null,
    ...(untouched(form, 'openingBalance')
      ? {}
      : { initialBalance: isDebtType(form.type) ? -Math.abs(typed) : typed }),
    ownerMemberId: form.ownerMemberId,
    keepPrivate: form.ownerMemberId !== null && form.keepPrivate,
    includeInNetWorth: form.includeInNetWorth,
    // Only a card has a limit; any other type clears it.
    ...(form.type === 'credit_card' && untouched(form, 'creditLimit')
      ? {}
      : { creditLimit: form.type === 'credit_card' && limit !== 'invalid' ? limit : null }),
  };
}

/** Bank statements no account holds yet, each with the account it most likely belongs to. */
export function useUnlinkedStatements() {
  const workspaceId = useWorkspaceId();
  const unlinked = useQuery({
    queryKey: queryKeys.walletsUnlinked(workspaceId),
    queryFn: ({ signal }) =>
      apiQueryDecoded({
        url: '/wallets/unlinked-statements',
        signal,
        contract: 'AccountStatementList',
      }),
    enabled: Boolean(workspaceId),
  });
  return unlinked.data ?? [];
}

/** Every account with its balance, the totals, and the statements no account holds yet. */
export function useAccounts() {
  const workspaceId = useWorkspaceId();
  const ready = Boolean(workspaceId);

  const accounts = useQuery({
    queryKey: queryKeys.wallets(workspaceId),
    queryFn: ({ signal }) => apiQueryDecoded({ url: '/wallets', signal, contract: 'WalletList' }),
    enabled: ready,
  });
  const summary = useQuery({
    queryKey: queryKeys.walletsSummary(workspaceId),
    queryFn: ({ signal }) =>
      apiQueryDecoded({ url: '/wallets/summary', signal, contract: 'WalletSummary' }),
    enabled: ready,
  });
  const unlinked = useUnlinkedStatements();

  return {
    accounts: accounts.data ?? [],
    summary: summary.data ?? null,
    unlinked,
    isPending: accounts.isPending,
    isFetching: accounts.isFetching,
    error: accounts.error,
  };
}

/** One account with its balance history, its statements and its latest rows. */
export function useAccount(id: string) {
  const workspaceId = useWorkspaceId();
  const ready = Boolean(workspaceId && id);
  const base = queryKeys.wallet(workspaceId, id);

  const account = useQuery({
    queryKey: base,
    queryFn: ({ signal }) =>
      apiQueryDecoded({ url: `/wallets/${id}`, signal, contract: 'WalletItem' }),
    enabled: ready,
  });
  const series = useQuery({
    queryKey: [...base, 'series'],
    queryFn: ({ signal }) =>
      apiQueryDecoded({ url: `/wallets/${id}/series`, signal, contract: 'WalletSeries' }),
    enabled: ready,
  });
  const statements = useQuery({
    queryKey: [...base, 'statements'],
    queryFn: ({ signal }) =>
      apiQueryDecoded({
        url: `/wallets/${id}/statements`,
        signal,
        contract: 'AccountStatementList',
      }),
    enabled: ready,
  });
  const transactions = useQuery({
    queryKey: [...base, 'transactions'],
    // A `{ data, total }` page: checked raw, since apiQueryDecoded would unwrap `data`.
    queryFn: async ({ signal }) => {
      const url = `/transactions?walletId=${id}&running_balance=1&limit=50`;
      const response = await apiClient.get(url, { signal });
      return checkContract('TransactionListPage', response.data, url);
    },
    enabled: ready,
  });

  return {
    account: account.data ?? null,
    series: series.data ?? [],
    statements: statements.data ?? [],
    transactions: transactions.data?.data ?? [],
    isPending: account.isPending,
    error: account.error,
  };
}

/**
 * Writes to accounts; each one refreshes every figure an account feeds (net
 * worth, forecast…). A failure is said in a toast, in the server's words when
 * it gave a known code ("the account holds EUR; the statement is in USD").
 */
export function useAccountMutations(failedText: string) {
  const mutation = useMutation({
    mutationFn: (request: () => Promise<unknown>) => request(),
    onError: error => toast.error(getApiErrorMessage(error, failedText)),
    onSettled: () => invalidateFinancialData(),
  });

  const run = (request: () => Promise<unknown>) =>
    mutation
      .mutateAsync(request)
      .then(() => true)
      .catch(() => false);

  return {
    saving: mutation.isPending,
    create: (form: AccountForm) =>
      run(async () => {
        const response = await apiClient.post('/wallets', {
          ...toPayload(form),
          ...(form.statementIds?.length ? { statementIds: form.statementIds } : {}),
        } satisfies ContractInput<'CreateWalletRequest'>);
        return response.data;
      }),
    update: (id: string, form: AccountForm) =>
      run(() =>
        apiClient.put(
          `/wallets/${id}`,
          toPayload(form) satisfies ContractInput<'UpdateWalletBody'>,
        ),
      ),
    setActive: (id: string, isActive: boolean) =>
      run(() =>
        apiClient.put(`/wallets/${id}`, { isActive } satisfies ContractInput<'UpdateWalletBody'>),
      ),
    remove: (id: string) => run(() => apiClient.delete(`/wallets/${id}`)),
    attach: (id: string, statementIds: string[]) =>
      run(async () => {
        const response = await apiClient.post(`/wallets/${id}/statements`, {
          statementIds,
        } satisfies ContractInput<'AttachStatementsBody'>);
        return checkContract('AttachStatementsResult', response.data, `/wallets/${id}/statements`);
      }),
    detach: (id: string, statementId: string) =>
      run(() => apiClient.delete(`/wallets/${id}/statements/${statementId}`)),
  };
}
