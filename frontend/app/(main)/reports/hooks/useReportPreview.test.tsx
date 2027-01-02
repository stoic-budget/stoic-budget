// @vitest-environment jsdom
import { waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHookWithQuery } from '@/app/test/query-wrapper';
import { useReportPreview } from './useReportPreview';

const post = vi.hoisted(() => vi.fn());
vi.mock('@/app/lib/api', () => ({ default: { post } }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));

const body = (dateFrom: string) => ({
  templateId: 'pnl',
  dateFrom,
  dateTo: '2026-03-31',
  format: 'excel' as const,
});
const answer = (subtitle: string) => ({
  data: { title: 'P&L', subtitle, sections: [], truncated: false },
});

describe('useReportPreview', () => {
  beforeEach(() => {
    post.mockReset();
  });

  it('asks again for the new parameters, keeping the old figures meanwhile', async () => {
    post.mockResolvedValueOnce(answer('first')).mockReturnValue(new Promise(() => {}));
    const { result, rerender } = renderHookWithQuery(useReportPreview, {
      initialProps: body('2026-01-01'),
    });
    await waitFor(() => expect(result.current.preview?.subtitle).toBe('first'));

    rerender(body('2026-02-01'));

    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls[1]?.[1]).toEqual(body('2026-02-01'));
    expect(result.current.preview?.subtitle).toBe('first');
  });

  it('hands back the refusal', async () => {
    const refusal = new Error('too long');
    post.mockRejectedValue(refusal);

    const { result } = renderHookWithQuery(useReportPreview, { initialProps: body('2020-01-01') });

    await waitFor(() => expect(result.current.error).toBe(refusal));
  });

  it('asks nothing for a template without a preview', async () => {
    const { result } = renderHookWithQuery(useReportPreview, { initialProps: null });

    await new Promise(resolve => setTimeout(resolve, 400));

    expect(post).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);
  });
});
