import { act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderHookWithQuery } from '@/app/test/query-wrapper';

const post = vi.fn();
const toastPlain = vi.fn();

vi.mock('@/app/lib/api', () => ({ default: { post: (...args: unknown[]) => post(...args) } }));
vi.mock('@/app/lib/query-fn-schema', () => ({
  checkContract: async (_name: string, data: unknown) => data,
  apiQueryDecoded: async () => [],
}));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({
    failed: { value: 'Generic failure' },
    pricesUpdated: { value: '' },
    pricesFailed: { value: '' },
    holdingNoPrice: { value: 'No price found for {{name}}.' },
  }),
}));
vi.mock('react-hot-toast', () => ({
  default: Object.assign((...args: unknown[]) => toastPlain(...args), {
    error: vi.fn(),
    success: vi.fn(),
  }),
}));

import { useInvestments } from './useInvestments';

const added = (pricedAt: string | null) => ({
  data: { id: 'h1', symbol: 'ACME', name: 'ACME', price: pricedAt ? 7 : 0, pricedAt },
});

describe('useInvestments.addHolding', () => {
  it('says when the source gave no price for the ticker just added (#696)', async () => {
    post.mockResolvedValueOnce(added(null));
    const { result } = renderHookWithQuery(() => useInvestments());

    await act(async () => {
      await result.current.addHolding('acc-1', { symbol: 'ACME', quantity: 10 });
    });

    expect(toastPlain).toHaveBeenCalledWith('No price found for ACME.', { duration: 8000 });
  });

  it('says nothing when the ticker was priced', async () => {
    toastPlain.mockClear();
    post.mockResolvedValueOnce(added('2026-11-30T06:00:00Z'));
    const { result } = renderHookWithQuery(() => useInvestments());

    await act(async () => {
      await result.current.addHolding('acc-1', { symbol: 'ACME', quantity: 10 });
    });

    expect(toastPlain).not.toHaveBeenCalled();
  });
});
