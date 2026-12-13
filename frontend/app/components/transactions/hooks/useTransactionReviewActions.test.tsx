import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type React from 'react';
import { describe, expect, it, vi } from 'vitest';
import apiClient from '@/app/lib/api';
import { queryKeys } from '@/app/lib/query-keys';
import { apiResponse } from '@/app/test/api-response';
import { useTransactionReviewActions } from './useTransactionReviewActions';

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
vi.mock('@/app/lib/query-client', () => ({ getQueryClient: () => client }));
vi.mock('@/app/lib/api', () => ({ default: { delete: vi.fn(), post: vi.fn() } }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const messages = { confirmed: 'ok', confirmFailed: 'no', deleted: 'gone', deleteFailed: 'no' };
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

/** A mounted query, as the open drawer holds one, that counts how often it asks. */
function watch(queryKey: readonly unknown[]) {
  const queryFn = vi.fn(async () => ({ ok: true }));
  const observer = new QueryObserver(client, { queryKey, queryFn });
  observer.subscribe(() => undefined);
  return queryFn;
}

describe('useTransactionReviewActions', () => {
  it('does not ask again for the deleted row, while every other figure refreshes', async () => {
    const workspaceId = 'ws-1';
    const deleted = 'row-1';
    const rowQueries = [
      queryKeys.transactions({
        workspaceId,
        params: { view: 'comment-edit', transactionId: deleted },
      }),
      queryKeys.transactionGoal({ workspaceId, transactionId: deleted }),
      queryKeys.transactionAttachments(workspaceId, deleted),
    ].map(watch);
    const list = watch(queryKeys.transactions({ workspaceId, params: { page: 1 } }));
    await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
    vi.mocked(apiClient.delete).mockResolvedValue(apiResponse(null));

    const { result } = renderHook(() => useTransactionReviewActions(messages), { wrapper });
    act(() => result.current.remove(deleted));

    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    for (const rowQuery of rowQueries) {
      expect(rowQuery).toHaveBeenCalledTimes(1);
    }
  });
});
