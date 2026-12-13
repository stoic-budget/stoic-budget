import { waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiQueryDecoded } from '@/app/lib/query-fn-schema';
import { renderHookWithQuery } from '@/app/test/query-wrapper';
import { useTransactionsOverview } from './use-all-transactions';

const workspace = vi.hoisted(() => ({
  current: null as { id: string; currency: string } | null,
}));

vi.mock('@/app/lib/api', () => ({ default: { get: vi.fn() } }));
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
});
