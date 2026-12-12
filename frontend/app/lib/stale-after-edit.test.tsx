// @vitest-environment jsdom
/**
 * Edits whose figures show on other pages. React Query keeps an answer for 30 s,
 * so a write that does not mark it stale leaves the other page on the old one.
 */
import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useLoanMutations } from '@/app/(main)/accounts/hooks/useLoan';
import { useBudgetsPage } from '@/app/(main)/budgets/hooks/useBudgetsPage';
import { useCrypto } from '@/app/(main)/crypto/hooks/useCrypto';
import { useInvestments } from '@/app/(main)/net-worth/hooks/useInvestments';
import { useMetals } from '@/app/(main)/net-worth/hooks/useMetals';
import { useSubscriptionsPage } from '@/app/(main)/subscriptions/hooks/useSubscriptionsPage';
import { useUpdatePayee } from '@/app/components/payees/usePayees';
import { getQueryClient } from './query-client';

const ok = vi.hoisted(() => async () => ({ data: { id: 'new-1' } }));
vi.mock('@/app/lib/api', () => ({
  default: { get: ok, post: ok, put: ok, patch: ok, delete: ok },
  gmailReceiptsApi: {},
}));
vi.mock('@/app/lib/query-fn-schema', () => ({
  checkContract: async (_name: string, payload: unknown) => payload,
  apiQueryDecoded: async () => [],
}));
vi.mock('@/app/components/dashboard/use-period-label', () => ({
  usePresentPeriod: () => ({ measuredOn: () => '2026-03-31' }),
}));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/contexts/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentWorkspace: { id: 'ws-1', currency: 'EUR' }, loading: false }),
  useReadOnlyWorkspace: () => ({ isReadOnly: false, version: null }),
}));
vi.mock('@/app/i18n', () => {
  const text: unknown = new Proxy(
    {},
    { get: (_target, key) => (key === 'value' ? '' : text) },
  );
  return { useIntlayer: () => text, useLocale: () => ({ locale: 'en' }) };
});
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/budgets',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
  toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={getQueryClient()}>{children}</QueryClientProvider>
);

/** Does `write` through the hook and expects the cached answers under `roots` to be stale. */
async function expectStale<T>(
  hook: () => T,
  write: (result: T) => unknown,
  roots: string[],
): Promise<void> {
  const client = getQueryClient();
  for (const root of roots) client.setQueryData([root, 'ws-1', 'elsewhere'], {});
  const { result } = renderHook(hook, { wrapper });
  await act(async () => {
    await write(result.current);
  });
  await waitFor(() => {
    const fresh = roots.filter(
      root => !client.getQueryState([root, 'ws-1', 'elsewhere'])?.isInvalidated,
    );
    expect(fresh).toEqual([]);
  });
}

describe('figures elsewhere are marked stale after', () => {
  afterEach(() => getQueryClient().clear());

  it('a budget change: the goal page and Advice', () =>
    expectStale(useBudgetsPage, page => page.handleDelete('budget-1'), ['goals', 'insights']));

  it('loan terms: Forecast and Pay', () =>
    expectStale(
      () => useLoanMutations('wallet-1', ''),
      loan => loan.remove(),
      ['forecast', 'payables'],
    ));

  it('a subscription: Forecast and the budgets’ reserve', () =>
    expectStale(useSubscriptionsPage, page => page.handleConfirm('sub-1'), [
      'forecast',
      'budgets',
    ]));

  it('an investment: the balance sheet', () =>
    expectStale(useInvestments, page => page.deleteAccount('account-1'), ['balance-sheet']));

  it('a metal lot: the balance sheet', () =>
    expectStale(useMetals, page => page.deleteLot('lot-1'), ['balance-sheet']));

  it('a crypto wallet: net worth and the balance sheet', () =>
    expectStale(useCrypto, page => page.removeWallet('wallet-1'), [
      'net-worth',
      'balance-sheet',
    ]));

  it('a payee rename: statements, receipts and reports', () =>
    expectStale(
      useUpdatePayee,
      update => update.mutateAsync({ id: 'payee-1', name: 'ACME Store' }),
      ['statements', 'receipt-documents', 'reports'],
    ));
});
