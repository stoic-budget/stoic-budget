// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import type { InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import apiClient from '@/app/lib/api';
import { useDecimalMarkAnswer } from './useDecimalMarkAnswer';

vi.mock('@/app/lib/invalidate-document-lists', () => ({ invalidateFinancialData: vi.fn() }));

/**
 * The real axios instance, with only its transport replaced: what leaves the
 * app is what the server sees. A body of `null` went out as the JSON text
 * "null" and the server refused it, which a test that mocks `apiClient` cannot see.
 */
describe('useDecimalMarkAnswer request', () => {
  const original = apiClient.defaults.adapter;
  const sent: InternalAxiosRequestConfig[] = [];

  beforeEach(() => {
    sent.length = 0;
    apiClient.defaults.adapter = (async (config: InternalAxiosRequestConfig) => {
      sent.push(config);
      const data = config.method === 'get' ? { status: 'needs_review' } : { id: 'stmt-1' };
      return { data, status: 200, statusText: 'OK', headers: {}, config };
    }) as typeof apiClient.defaults.adapter;
  });
  afterEach(() => {
    apiClient.defaults.adapter = original;
  });

  it('posts the reprocess with no body, and the mark and mode in the query', async () => {
    const onRead = vi.fn();
    const { result } = renderHook(() => useDecimalMarkAnswer('stmt-1', onRead, 'failed'));
    await act(async () => result.current.answer(','));

    const post = sent.find(config => config.method === 'post');
    expect(post?.url).toBe('/statements/stmt-1/reprocess');
    expect(post?.data).toBeUndefined();
    expect(post?.params).toEqual({ mode: 'replace', decimalMark: ',' });
    expect(onRead).toHaveBeenCalled();
  });
});
