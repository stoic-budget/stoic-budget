// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useGoals } from './useGoals';

const api = vi.hoisted(() => ({ post: vi.fn(), put: vi.fn(), delete: vi.fn() }));
vi.mock('@/app/lib/api', () => ({ default: api }));
vi.mock('react-hot-toast', () => ({ default: { error: vi.fn() } }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/lib/query-fn-schema', () => ({
  apiQueryDecoded: vi.fn(async () => []),
  checkContract: vi.fn(async (_name: string, data: unknown) => data),
}));

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

describe('useGoals: Add money', () => {
  beforeEach(() => {
    api.post.mockReset();
    api.delete.mockReset();
  });

  // #1360: a double click on Save sent two contributions, €100 became €200.
  it('sends one contribution for two Saves in the same moment', async () => {
    let answer: (value: unknown) => void = () => {};
    api.post.mockImplementation(() => new Promise(resolve => (answer = resolve)));
    const { result } = renderHook(() => useGoals(), { wrapper });

    let first: Promise<boolean> = Promise.resolve(false);
    let second: Promise<boolean> = Promise.resolve(false);
    act(() => {
      first = result.current.addContribution('goal-1', 100, '', 'key-1');
      second = result.current.addContribution('goal-1', 100, '', 'key-1');
    });
    await vi.waitFor(() => expect(api.post).toHaveBeenCalled());
    await act(async () => {
      answer({ data: {} });
      await first;
    });

    expect(api.post).toHaveBeenCalledTimes(1);
    expect(await second).toBe(false);
  });

  it('sends the form key with the amount, so an edited retry is a new contribution', async () => {
    api.post.mockResolvedValue({ data: {} });
    const { result } = renderHook(() => useGoals(), { wrapper });

    await act(async () => {
      await result.current.addContribution('goal-1', 100, ' gift ', 'key-2');
      await result.current.addContribution('goal-1', 250, ' gift ', 'key-2');
    });

    expect(api.post).toHaveBeenNthCalledWith(
      1,
      '/goals/goal-1/contributions',
      { amount: 100, note: 'gift' },
      { headers: { 'idempotency-key': 'key-2:100' } },
    );
    expect(api.post.mock.calls[1]?.[2]).toEqual({ headers: { 'idempotency-key': 'key-2:250' } });
  });

  it('still deletes a goal while a contribution is on its way', async () => {
    api.post.mockImplementation(() => new Promise(() => undefined));
    api.delete.mockResolvedValue({ data: {} });
    const { result } = renderHook(() => useGoals(), { wrapper });

    act(() => {
      void result.current.addContribution('goal-1', 100, '', 'key-3');
    });
    await act(async () => {
      await result.current.deleteGoal('goal-2');
    });

    expect(api.delete).toHaveBeenCalledWith('/goals/goal-2');
  });
});

describe('useGoals: Edit', () => {
  // A field left out keeps the saved date, so an emptied one has to travel as null.
  it('sends an emptied deadline as null', async () => {
    api.put.mockResolvedValue({ data: {} });
    const { result } = renderHook(() => useGoals(), { wrapper });

    await act(async () => {
      await result.current.updateGoal('goal-1', {
        name: 'Kayak',
        targetAmount: 1000,
        targetDate: '',
        walletId: null,
      });
    });

    expect(api.put).toHaveBeenCalledWith(
      '/goals/goal-1',
      expect.objectContaining({ targetDate: null }),
    );
  });
});
