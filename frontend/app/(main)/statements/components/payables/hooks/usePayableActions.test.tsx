// @vitest-environment jsdom
import { act } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Payable } from '@/app/lib/payables-api';
import { renderHookWithQuery } from '@/app/test/query-wrapper';
import { usePayableActions } from './usePayableActions';

const api = vi.hoisted(() => ({ getOne: vi.fn(), update: vi.fn(), bookPayment: vi.fn() }));
vi.mock('@/app/lib/payables-api', () => ({ payablesApi: api }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'workspace-1' }));
vi.mock('@/app/i18n', () => ({
  useIntlayer: () => new Proxy({}, { get: () => ({ value: '' }) }),
}));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const bill = { id: 'payable-1', vendor: 'Client One' } as Payable;
const booking = (paymentId: string) => ({ paymentId, payload: { payFromWalletId: 'wallet-1' } });

describe('usePayableActions: saving the edit form', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.getOne.mockResolvedValue(bill);
  });

  const save = async () => {
    const reload = vi.fn(async () => undefined);
    const hook = renderHookWithQuery(() =>
      usePayableActions({ direction: 'receivable', reload, toasts: {} as never }),
    );
    await act(() => hook.result.current.handleEdit(bill));
    await act(() =>
      hook.result.current.handleSave({ vendor: 'Client One' }, [
        booking('payment-1'),
        booking('payment-2'),
      ]),
    );
    return { hook, reload };
  };

  it('books every chosen account after the entry itself', async () => {
    await save();

    expect(api.update).toHaveBeenCalledWith('payable-1', { vendor: 'Client One' });
    expect(api.bookPayment.mock.calls).toEqual([
      ['payable-1', 'payment-1', { payFromWalletId: 'wallet-1' }],
      ['payable-1', 'payment-2', { payFromWalletId: 'wallet-1' }],
    ]);
  });

  it('keeps the form open and reads the list again when a booking fails', async () => {
    api.bookPayment.mockResolvedValueOnce(bill).mockRejectedValueOnce(new Error('refused'));

    const { hook, reload } = await save();

    expect(hook.result.current.drawerOpen).toBe(true);
    expect(reload).toHaveBeenCalled();
  });
});
