import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  forgetUploadedStatement,
  rememberUploadedStatements,
  settleUploadedStatements,
  useUploadedStatementIds,
} from './uploaded-statements-store';

describe('uploaded statements store', () => {
  it('remembers what an upload created until the person answers', () => {
    const { result } = renderHook(() => useUploadedStatementIds());
    expect(result.current).toEqual([]);

    act(() => rememberUploadedStatements(['st-1', 'st-2']));
    expect(result.current).toEqual(['st-1', 'st-2']);

    act(() => forgetUploadedStatement('st-1'));
    expect(result.current).toEqual(['st-2']);

    act(() => forgetUploadedStatement('st-2'));
    expect(result.current).toEqual([]);
  });

  describe('settling after a list fetch', () => {
    afterEach(() => vi.useRealTimers());

    it('stops waiting for ids the list does not hold, but not for ones uploaded after the fetch', () => {
      vi.useFakeTimers({ now: 1_000 });
      const { result } = renderHook(() => useUploadedStatementIds());
      act(() => rememberUploadedStatements(['gone', 'listed']));
      vi.setSystemTime(2_000);
      act(() => rememberUploadedStatements(['newer']));

      act(() => settleUploadedStatements(['listed'], 1_500));
      expect(result.current).toEqual(['listed', 'newer']);
      act(() => forgetUploadedStatement('listed'));
      act(() => forgetUploadedStatement('newer'));
    });

    it('gives up on an id that waited more than fifteen minutes', () => {
      vi.useFakeTimers({ now: 1_000 });
      const { result } = renderHook(() => useUploadedStatementIds());
      act(() => rememberUploadedStatements(['empty']));
      vi.setSystemTime(1_000 + 16 * 60 * 1000);

      act(() => settleUploadedStatements(['empty'], Date.now()));
      expect(result.current).toEqual([]);
    });
  });
});
