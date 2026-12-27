// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { useGoalDetail } from './useGoalDetail';

const api = vi.hoisted(() => ({ delete: vi.fn() }));
const toast = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock('@/app/lib/api', () => ({ default: api }));
vi.mock('react-hot-toast', () => ({ default: toast }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({ removeFailed: { value: "Couldn't remove the movement" } }),
}));
vi.mock('@/app/lib/query-fn-schema', () => ({ apiQueryDecoded: vi.fn(async () => null) }));

const refusal = 'Withdrawals have already taken out the money this deposit put in. Remove them first';
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

describe('useGoalDetail removing a movement', () => {
  it('says why a deposit cannot be removed (#1811)', async () => {
    api.delete.mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        status: 409,
        data: { error: { code: 'GOAL_DEPOSIT_ALREADY_WITHDRAWN', message: refusal } },
      },
    });
    const { result } = renderHook(() => useGoalDetail('goal-1'), { wrapper });

    act(() => result.current.removeContribution('contribution-1'));

    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(toast.error.mock.calls[0][0]).toMatch(/Withdrawals have already/);
  });

  it('falls back to the plain message when the failure has no reason', async () => {
    toast.error.mockClear();
    api.delete.mockRejectedValueOnce({ status: 0 });
    const { result } = renderHook(() => useGoalDetail('goal-1'), { wrapper });

    act(() => result.current.removeContribution('contribution-1'));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't remove the movement"));
  });
});
