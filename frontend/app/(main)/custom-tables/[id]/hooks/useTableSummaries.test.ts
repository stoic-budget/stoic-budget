import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiResponse } from '@/app/test/api-response';

const patch = vi.fn();
const decoded = vi.fn();

vi.mock('@/app/lib/api', () => ({
  default: { patch: (...args: unknown[]) => patch(...args) },
}));
vi.mock('@/app/lib/query-fn-schema', () => ({
  apiQueryDecoded: (...args: unknown[]) => decoded(...args),
}));
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { error: vi.fn() }) }));

import { useTableSummaries } from './useTableSummaries';

// As the server answers them: the stored formula plus what it computed.
const TOTAL = {
  id: 'sum-1',
  title: 'Total',
  expression: 'SUM([amount])',
  resultType: 'number' as const,
  value: 120,
  error: null,
  currency: 'EUR',
  convertedAtTodayRate: true,
};
const COUNT = {
  id: 'sum-2',
  title: 'Rows',
  expression: 'COUNT([amount])',
  resultType: 'number' as const,
  value: 3,
  error: null,
};
const stored = ({ id, title, expression }: typeof COUNT) => ({ id, title, expression });
const messages = { loadFailed: 'load failed', saveFailed: 'save failed' };

const renderSummaries = async () => {
  const hook = renderHook(() =>
    useTableSummaries({ tableId: 'table-1', isAuthenticated: true, refreshToken: 0, messages }),
  );
  await waitFor(() => expect(hook.result.current.items).toHaveLength(2));
  return hook;
};

describe('useTableSummaries', () => {
  beforeEach(() => {
    patch.mockReset().mockResolvedValue(apiResponse({}));
    decoded.mockReset().mockResolvedValue({ items: [TOTAL, COUNT], missingRates: ['USD'] });
  });

  // The body is decoded with unknown keys refused: a computed value in it is a 400.
  it('saves an edited summary with only what is stored, for every summary', async () => {
    const { result } = await renderSummaries();
    const edited = { id: TOTAL.id, title: 'Total spent', expression: TOTAL.expression };

    await act(async () => {
      await result.current.upsert(edited);
    });

    expect(patch).toHaveBeenCalledWith('/custom-tables/table-1/view-settings/summaries', {
      summaries: [edited, stored(COUNT)],
    });
  });

  it('adds a summary after the stored ones', async () => {
    const { result } = await renderSummaries();
    const added = { title: 'Average', expression: 'AVG([amount])' };

    await act(async () => {
      await result.current.upsert(added);
    });

    expect(patch).toHaveBeenCalledWith('/custom-tables/table-1/view-settings/summaries', {
      summaries: [stored(TOTAL), stored(COUNT), added],
    });
  });
});
