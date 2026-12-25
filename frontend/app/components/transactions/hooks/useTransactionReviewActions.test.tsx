import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { act, render, renderHook, waitFor } from '@testing-library/react';
import type React from 'react';
import { describe, expect, it, vi } from 'vitest';
import toast from 'react-hot-toast';
import apiClient from '@/app/lib/api';
import { queryKeys } from '@/app/lib/query-keys';
import { apiResponse } from '@/app/test/api-response';
import { useTransactionReviewActions } from './useTransactionReviewActions';

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
vi.mock('@/app/lib/query-client', () => ({ getQueryClient: () => client }));
vi.mock('@/app/lib/api', () => ({ default: { delete: vi.fn(), post: vi.fn() } }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/app/i18n', () => ({
  useLocale: () => ({ locale: 'en' }),
  useIntlayer: () => ({
    labels: {
      confirmAllHeldOne: { value: '{{count}} row not confirmed: this statement is waiting for your check' },
      confirmAllHeldFew: { value: '{{count}} rows not confirmed: this statement is waiting for your check' },
      confirmAllHeldMany: { value: '{{count}} rows not confirmed: this statement is waiting for your check' },
    },
  }),
}));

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

  it('says the row waits for its statement\'s check instead of claiming it confirmed (#1770)', async () => {
    vi.mocked(apiClient.post).mockResolvedValue(apiResponse({ approved: 0, held: 1, heldStatements: [], heldStatementsWithheld: 0 }));

    const { result } = renderHook(() => useTransactionReviewActions(messages), { wrapper });
    act(() => result.current.confirm('row-2'));

    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    const { container } = render(<>{vi.mocked(toast.error).mock.calls[0][0] as React.ReactNode}</>);
    expect(container.textContent).toContain('1 row not confirmed: this statement is waiting for your check');
    expect(toast.success).not.toHaveBeenCalled();
  });
});
