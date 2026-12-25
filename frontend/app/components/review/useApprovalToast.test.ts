import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useApprovalToast } from './useApprovalToast';

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: toast }));
vi.mock('@/app/i18n', () => ({
  useLocale: () => ({ locale: 'en' }),
  useIntlayer: () => ({
    labels: {
      confirmAllHeldOne: { value: '{{count}} row not confirmed: this statement is waiting for your check' },
      confirmAllHeldFew: { value: '{{count}} rows not confirmed: this statement is waiting for your check' },
      confirmAllHeldMany: { value: '{{count}} rows not confirmed: this statement is waiting for your check' },
    },
  }),
}));

describe('useApprovalToast', () => {
  beforeEach(() => vi.clearAllMocks());
  const show = (result: { approved: number; held: number }) =>
    renderHook(() => useApprovalToast('Approved {{count}}')).result.current(result);

  it('says how many rows were confirmed when none waited', () => {
    show({ approved: 2, held: 0 });
    expect(toast.success).toHaveBeenCalledWith('Approved 2');
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('names the rows a held statement kept waiting, and claims no confirmation (#1770)', () => {
    show({ approved: 0, held: 3 });
    expect(toast.error).toHaveBeenCalledWith(
      '3 rows not confirmed: this statement is waiting for your check',
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('says both when only some rows were confirmed', () => {
    show({ approved: 1, held: 1 });
    expect(toast.success).toHaveBeenCalledWith('Approved 1');
    expect(toast.error).toHaveBeenCalledWith(
      '1 row not confirmed: this statement is waiting for your check',
    );
  });
});
