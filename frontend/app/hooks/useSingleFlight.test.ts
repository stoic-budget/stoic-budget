import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useSingleFlight } from './useSingleFlight';

describe('useSingleFlight', () => {
  // #1369: a double click on Save sent two POSTs and a "already exists" toast.
  it('drops a second call while the first is on its way', async () => {
    let finish: () => void = () => {};
    const run = vi.fn(() => new Promise<void>(resolve => (finish = resolve)));
    const { result } = renderHook(() => useSingleFlight(run));

    let first: Promise<void> = Promise.resolve();
    act(() => {
      first = result.current();
      void result.current();
    });
    await act(async () => {
      finish();
      await first;
    });

    expect(run).toHaveBeenCalledTimes(1);
  });

  it('runs again once the first call has settled, even after a failure', async () => {
    const run = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);
    const { result } = renderHook(() => useSingleFlight(run));

    await act(async () => {
      await result.current().catch(() => undefined);
    });
    await act(async () => {
      await result.current();
    });

    expect(run).toHaveBeenCalledTimes(2);
  });
});
