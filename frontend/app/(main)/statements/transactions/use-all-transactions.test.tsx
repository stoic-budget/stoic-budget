import { waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import apiClient from '@/app/lib/api';
import { apiQueryDecoded } from '@/app/lib/query-fn-schema';
import { renderHookWithQuery } from '@/app/test/query-wrapper';
import { EMPTY_FILTERS } from './transaction-filters';
import { useAllTransactions, useTransactionsOverview } from './use-all-transactions';
import { useTransactionTotals } from './use-transaction-totals';

const workspace = vi.hoisted(() => ({
  current: null as { id: string; currency: string } | null,
}));
const payPeriods = vi.hoisted(() => ({
  context: undefined as { monthStart: { kind: 'day'; day: number } } | undefined,
}));

vi.mock('@/app/lib/api', () => ({ default: { get: vi.fn(() => new Promise(() => undefined)) } }));
vi.mock('@/app/hooks/usePayPeriods', () => ({ usePayPeriods: () => payPeriods }));
vi.mock('@/app/lib/query-fn-schema', () => ({
  apiQueryDecoded: vi.fn(async () => ({ currency: 'EUR', months: [], categories: [] })),
  checkContract: vi.fn(),
}));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/contexts/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentWorkspace: workspace.current }),
}));

describe('useTransactionsOverview', () => {
  beforeEach(() => {
    workspace.current = null;
    payPeriods.context = undefined;
    vi.mocked(apiClient.get).mockClear();
    vi.mocked(apiQueryDecoded).mockClear();
  });

  it('waits for the workspace before asking, so no fallback currency is ever fetched', async () => {
    const { rerender } = renderHookWithQuery(() =>
      useTransactionsOverview({ kind: 'month', month: '2026-03' }),
    );
    expect(apiQueryDecoded).not.toHaveBeenCalled();

    workspace.current = { id: 'ws-1', currency: 'EUR' };
    rerender();

    await waitFor(() => expect(apiQueryDecoded).toHaveBeenCalledTimes(1));
    expect(vi.mocked(apiQueryDecoded).mock.calls[0]?.[0]).toMatchObject({
      params: { convertTo: 'EUR' },
    });
  });

  it("asks for the workspace's own month when it starts on another day", async () => {
    workspace.current = { id: 'ws-1', currency: 'EUR' };
    payPeriods.context = { monthStart: { kind: 'day', day: 15 } };
    const period = { kind: 'month', month: '2026-02' } as const;
    renderHookWithQuery(() => {
      useAllTransactions(period, 1, EMPTY_FILTERS);
      useTransactionsOverview(period);
    });

    await waitFor(() => expect(apiQueryDecoded).toHaveBeenCalledTimes(1));
    expect(vi.mocked(apiQueryDecoded).mock.calls[0]?.[0]).toMatchObject({
      params: { dateFrom: '2026-02-15', dateTo: '2026-03-14' },
    });
    expect(vi.mocked(apiClient.get).mock.calls[0]?.[1]).toMatchObject({
      params: { startDate: '2026-02-15', endDate: '2026-03-14' },
    });
  });

  it('sums the same days the list shows when the month starts on another day', async () => {
    payPeriods.context = { monthStart: { kind: 'day', day: 15 } };
    const period = { kind: 'month', month: '2026-02' } as const;
    const filters = { ...EMPTY_FILTERS, noPayee: true };
    renderHookWithQuery(() => {
      useAllTransactions(period, 1, filters);
      useTransactionTotals({ period, filters, enabled: true });
    });

    await waitFor(() => expect(apiQueryDecoded).toHaveBeenCalledTimes(1));
    const listed = vi.mocked(apiClient.get).mock.calls[0]?.[1] as { params: object };
    expect(vi.mocked(apiQueryDecoded).mock.calls[0]?.[0]).toMatchObject({
      url: '/transactions/totals',
      params: { startDate: '2026-02-15', endDate: '2026-03-14', noPayee: true },
    });
    expect(listed.params).toMatchObject({ startDate: '2026-02-15', endDate: '2026-03-14' });
  });
});
