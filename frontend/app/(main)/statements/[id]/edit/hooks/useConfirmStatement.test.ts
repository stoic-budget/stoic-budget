import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
      confirmAllHeldOne: { value: '{{count}} row not confirmed: this statement is waiting for your check' },
      confirmAllHeldFew: { value: '{{count}} rows not confirmed: this statement is waiting for your check' },
      confirmAllHeldMany: { value: '{{count}} rows not confirmed: this statement is waiting for your check' },
    },
  }),
}));

describe('useConfirmStatement', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    [1, '1 row still needs a category'],
    [3, '3 rows still need a category'],
  ])('reports %i uncategorised rows in the right number', async (uncategorized, message) => {
    api.post.mockResolvedValue({ data: { approved: 0, uncategorized, held: 0 } });
    const { result } = renderHook(() =>
      useConfirmStatement('statement-1', async () => undefined, { done: '', failed: '' }),
    );

    await act(() => result.current.confirmAll());

    expect(toast.error).toHaveBeenLastCalledWith(message);
  });

  const confirm = async (data: { approved: number; uncategorized: number; held: number }) => {
    api.post.mockResolvedValue({ data });
    const { result } = renderHook(() =>
      useConfirmStatement('statement-1', async () => undefined, {
        done: 'Confirmed {count} rows',
        failed: '',
      }),
    );
    await act(() => result.current.confirmAll());
  };

  it('says only that rows need a category when nothing was confirmed', async () => {
    await confirm({ approved: 0, uncategorized: 4, held: 0 });
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it('confirms and also reports what is left', async () => {
    await confirm({ approved: 3, uncategorized: 1, held: 0 });
    expect(toast.success).toHaveBeenCalledWith('Confirmed 3 rows');
    expect(toast.error).toHaveBeenCalledTimes(1);
  });

  it('still says "Confirmed 0 rows" when there was nothing to confirm', async () => {
    await confirm({ approved: 0, uncategorized: 0, held: 0 });
    expect(toast.success).toHaveBeenCalledWith('Confirmed 0 rows');
  });

  it('names the rows a held statement kept back, and claims no confirmation', async () => {
    await confirm({ approved: 0, uncategorized: 0, held: 3 });
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(
      '3 rows not confirmed: this statement is waiting for your check',
    );
  });
});
