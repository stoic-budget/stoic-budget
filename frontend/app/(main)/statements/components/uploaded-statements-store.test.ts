import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  forgetUploadedStatement,
  rememberUploadedStatements,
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
});
