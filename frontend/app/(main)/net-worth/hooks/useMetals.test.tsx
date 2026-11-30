import { act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createTestQueryClient, renderHookWithQuery } from '@/app/test/query-wrapper';

const post = vi.fn();
const toastError = vi.fn();

vi.mock('@/app/lib/api', () => ({ default: { post: (...args: unknown[]) => post(...args) } }));
vi.mock('@/app/lib/query-fn-schema', () => ({
  checkContract: async (_name: string, data: unknown) => data,
  apiQueryDecoded: async () => ({ lots: [], sales: [] }),
}));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({ failed: { value: 'Generic failure' }, pricesUpdated: { value: '' } }),
}));
vi.mock('react-hot-toast', () => ({
  default: { error: (...args: unknown[]) => toastError(...args), success: vi.fn() },
}));

import { useMetals } from './useMetals';

describe('useMetals', () => {
  it('shows why a sale was refused and re-reads the lots', async () => {
    const reason = 'The lot does not hold that many pieces';
    post.mockRejectedValueOnce({
      isAxiosError: true,
      message: 'Request failed with status code 400',
      response: { status: 400, data: { error: { code: 'METALS_SALE_EXCEEDS_LOT', message: reason } } },
    });
    const client = createTestQueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const { result } = renderHookWithQuery(() => useMetals(), { client });

    await act(async () => {
      await result.current.sellLot('lot-1', { quantity: 6 }).catch(() => undefined);
    });

    // The code's own text, not the generic toast.
    expect(toastError).toHaveBeenCalledWith(expect.not.stringContaining('Generic failure'));
    expect(toastError.mock.calls[0][0]).toBeTruthy();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['metals', 'ws-1'] });
  });
});
