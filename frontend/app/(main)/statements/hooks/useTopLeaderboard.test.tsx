import { renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const answer = vi.fn();
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/hooks/usePayPeriods', () => ({ usePayPeriods: () => ({ context: null }) }));
vi.mock('@/app/(main)/statements/components/analytics/flow/analytics-period', () => ({
  useAnalyticsPeriod: () => null,
}));
vi.mock('@/app/lib/query-fn-schema', () => ({ apiQueryDecoded: (o: unknown) => answer(o) }));

import { useTopLeaderboard } from './useTopLeaderboard';

const client = new QueryClient();
const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(QueryClientProvider, { client }, children);

describe('useTopLeaderboard', () => {
  beforeEach(() => {
    answer.mockReset();
  });

  it('shows no rows of the old type while the next type loads', async () => {
    answer.mockImplementation((call?: { params: { type: string } }) =>
      call?.params.type === 'expense'
        ? Promise.resolve({ rows: [{ id: 'spend' }] })
        : new Promise(() => {}),
    );
    const month = new Date(2026, 10, 1);
    const { result, rerender } = renderHook(
      ({ type }: { type: 'expense' | 'income' }) => useTopLeaderboard('category', type, month),
      { wrapper, initialProps: { type: 'expense' as 'expense' | 'income' } },
    );
    await waitFor(() => expect(result.current.data).toBeDefined());
    rerender({ type: 'income' });
    expect(result.current.data).toBeUndefined();
    expect(result.current.isPending).toBe(true);
  });
});
