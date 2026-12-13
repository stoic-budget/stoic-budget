import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useConfirmStatement } from './useConfirmStatement';

const api = vi.hoisted(() => ({ post: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock('@/app/lib/api', () => ({ default: api }));
vi.mock('react-hot-toast', () => ({ toast }));
vi.mock('@/app/lib/invalidate-document-lists', () => ({ invalidateFinancialData: vi.fn() }));
vi.mock('@/app/i18n', () => ({
  useLocale: () => ({ locale: 'en' }),
  useIntlayer: () => ({
    labels: {
      confirmAllUncategorizedOne: { value: '{{count}} row still needs a category' },
      confirmAllUncategorizedFew: { value: '{{count}} rows still need a category' },
      confirmAllUncategorizedMany: { value: '{{count}} rows still need a category' },
    },
  }),
}));

describe('useConfirmStatement', () => {
  it.each([
    [1, '1 row still needs a category'],
    [3, '3 rows still need a category'],
  ])('reports %i uncategorised rows in the right number', async (uncategorized, message) => {
    api.post.mockResolvedValue({ data: { approved: 0, uncategorized } });
    const { result } = renderHook(() =>
      useConfirmStatement('statement-1', async () => undefined, { done: '', failed: '' }),
    );

    await act(() => result.current.confirmAll());

    expect(toast.error).toHaveBeenLastCalledWith(message);
  });
});
