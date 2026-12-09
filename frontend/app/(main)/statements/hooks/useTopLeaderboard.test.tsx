// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTopLeaderboard } from './useTopLeaderboard';

const fetched = vi.hoisted(() => vi.fn());
const period = vi.hoisted(() => ({
  analytics: null as { from: string; to: string; label: string } | null,
  payPeriods: undefined as unknown,
}));

vi.mock('@/app/lib/query-fn-schema', () => ({ apiQueryDecoded: fetched }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/hooks/usePayPeriods', () => ({
  usePayPeriods: () => ({ data: undefined, context: period.payPeriods }),
}));
vi.mock('@/app/(main)/statements/components/analytics/flow/analytics-period', () => ({
  useAnalyticsPeriod: () => period.analytics,
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {children}
  </QueryClientProvider>
);
const march = new Date(2026, 2, 1);
const asked = () => fetched.mock.calls.at(-1)?.[0];

describe('useTopLeaderboard', () => {
  beforeEach(() => {
    fetched.mockReset();
    fetched.mockResolvedValue({ rows: [], records: [] });
    period.analytics = null;
    period.payPeriods = undefined;
  });

  it('asks the server for the calendar month by default', async () => {
    renderHook(() => useTopLeaderboard('category', 'expense', march), { wrapper });
    await waitFor(() => expect(fetched).toHaveBeenCalled());
    expect(asked()).toMatchObject({
      url: '/reports/top-leaderboard',
      contract: 'TopLeaderboard',
      params: { groupBy: 'category', type: 'expense', dateFrom: '2026-03-01', dateTo: '2026-03-31' },
    });
  });

  it('asks for the workspace’s own month when it starts on another day', async () => {
    period.payPeriods = { monthStart: { kind: 'day', day: 15 } };
    renderHook(() => useTopLeaderboard('payee', 'income', march), { wrapper });
    await waitFor(() => expect(fetched).toHaveBeenCalled());
    expect(asked().params).toMatchObject({ dateFrom: '2026-03-15', dateTo: '2026-04-14' });
  });

  it('the page’s period wins over the section’s month', async () => {
    period.analytics = { from: '2026-01-01', to: '2026-03-20', label: 'Year to date' };
    renderHook(() => useTopLeaderboard('statement', 'expense', march), { wrapper });
    await waitFor(() => expect(fetched).toHaveBeenCalled());
    expect(asked().params).toMatchObject({ dateFrom: '2026-01-01', dateTo: '2026-03-20' });
  });

  it('adds the row id for a drill-down, and does not ask at all while none is picked (null)', async () => {
    renderHook(() => useTopLeaderboard('category', 'expense', march, 'bank:food'), { wrapper });
    await waitFor(() => expect(fetched).toHaveBeenCalled());
    expect(asked().params).toMatchObject({ rowId: 'bank:food' });
    fetched.mockClear();
    renderHook(() => useTopLeaderboard('category', 'expense', march, null), { wrapper });
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(fetched).not.toHaveBeenCalled();
  });

  it('keeps the tags table under the tags prefix, so a tag saved anywhere refreshes it', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const shared = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    renderHook(() => useTopLeaderboard('tag', 'expense', march), { wrapper: shared });
    renderHook(() => useTopLeaderboard('category', 'expense', march), { wrapper: shared });
    await waitFor(() => expect(fetched).toHaveBeenCalledTimes(2));
    await client.invalidateQueries({ queryKey: ['tags', 'ws-1'] });
    await waitFor(() => expect(fetched).toHaveBeenCalledTimes(3));
    expect(asked().params).toMatchObject({ groupBy: 'tag' });
  });
});
