// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReceiptTrashSection } from './ReceiptTrashSection';

/** Every text reads as its key, at any depth; the one with a placeholder keeps it. */
const textNode = (key: string): unknown =>
  new Proxy(
    {},
    {
      get: (_target, prop) =>
        prop === 'value'
          ? key === 'expenseNotRestored'
            ? 'expenseNotRestored: {reason}'
            : key === 'emptied'
              ? 'emptied: {count}'
              : key
          : typeof prop === 'string'
            ? textNode(prop)
            : undefined,
    },
  );
vi.mock('@/app/i18n', () => ({
  useIntlayer: () => textNode('root'),
  useLocale: () => ({ locale: 'en' }),
}));
vi.mock('@/app/components/ConfirmModal', () => ({
  default: ({
    isOpen,
    title,
    message,
    onConfirm,
    confirmText,
  }: {
    isOpen: boolean;
    title: string;
    message: React.ReactNode;
    onConfirm: () => void;
    confirmText: string;
  }) =>
    isOpen ? (
      <div role="dialog" aria-label={title}>
        <p>{message}</p>
        <button type="button" onClick={onConfirm}>
          {confirmText}
        </button>
      </div>
    ) : null,
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: toast }));
vi.mock('@/app/lib/api-error', () => ({
  translateErrorCode: (code: string) => `[${code}]`,
  getApiErrorMessage: (error: Error) => error.message,
}));
vi.mock('@/app/lib/invalidate-document-lists', () => ({ invalidateFinancialData: vi.fn() }));
const api = vi.hoisted(() => ({
  fetchReceiptTrash: vi.fn(),
  restoreReceipt: vi.fn(),
  purgeReceipt: vi.fn(),
  emptyReceiptTrash: vi.fn(),
}));
vi.mock('@/app/lib/receipt-trash-api', () => api);

const row = (id: string, fields: Record<string, unknown> = {}) => ({
  id,
  subject: `Receipt ${id}`,
  sender: 'shop@example.com',
  source: 'upload',
  vendor: 'ACME Store',
  amount: 25,
  currency: 'EUR',
  date: '2026-11-10',
  receivedAt: '2026-11-10T10:00:00.000Z',
  // Local noon: both are shown as the viewer's day, whatever zone the test runs in.
  deletedAt: '2026-12-01T12:00:00',
  purgesAt: '2026-12-31T12:00:00',
  hadExpense: true,
  ...fields,
});
const page = (receipts: unknown[]) => ({ receipts, total: receipts.length, limit: 30, offset: 0 });

describe('ReceiptTrashSection', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('shows nothing when no receipt is in the trash', async () => {
    api.fetchReceiptTrash.mockResolvedValue(page([]));
    const { container } = render(<ReceiptTrashSection />);
    await waitFor(() => expect(api.fetchReceiptTrash).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });

  it('lists each receipt with its vendor, amount, date, delete date and purge date', async () => {
    api.fetchReceiptTrash.mockResolvedValue(page([row('r1'), row('r2', { hadExpense: false, vendor: null })]));
    render(<ReceiptTrashSection />);

    const rows = await screen.findAllByTestId('receipt-trash-row');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText('ACME Store')).toBeTruthy();
    expect(within(rows[0]).getByText(/€25\.00/)).toBeTruthy();
    // The receipt's own day in the reader's format, not the stored "2026-11-10".
    expect(within(rows[0]).getByText(/Nov 10, 2026/)).toBeTruthy();
    expect(within(rows[0]).queryByText(/2026-11-10/)).toBeNull();
    expect(within(rows[0]).getByText(/Dec 1, 2026|Dec 01, 2026|01 Dec 2026|Dec 01/)).toBeTruthy();
    expect(within(rows[0]).getByText(/Dec 31, 2026|31 Dec 2026|Dec 31/)).toBeTruthy();
    // The expense line is only for a receipt whose delete took one, and promises nothing more than a try.
    expect(within(rows[0]).getByText('expenseHint')).toBeTruthy();
    expect(within(rows[1]).queryByText('expenseHint')).toBeNull();
    expect(within(rows[1]).getByText('Receipt r2')).toBeTruthy();
  });

  it("shows the trash times on the profile's clock, with the zone named", async () => {
    window.localStorage.setItem('user', JSON.stringify({ timeZone: 'Asia/Tokyo' }));
    api.fetchReceiptTrash.mockResolvedValue(
      page([row('r1', { deletedAt: '2026-12-01T20:30:00.000Z', purgesAt: '2026-12-31T20:30:00.000Z' })]),
    );
    render(<ReceiptTrashSection />);

    const [first] = await screen.findAllByTestId('receipt-trash-row');
    // 20:30 UTC is 05:30 the next morning in Tokyo; the label says which clock it is.
    expect(within(first).getByText(/Dec 02, 2026.*05:30.*GMT\+9/)).toBeTruthy();
    window.localStorage.removeItem('user');
  });

  it('restores one and says what became of its expense, never promising one', async () => {
    api.fetchReceiptTrash.mockResolvedValue(page([row('r1')]));
    api.restoreReceipt.mockResolvedValue({
      id: 'r1',
      statementRestored: true,
      transactionId: null,
      expenses: [
        { auditEventId: 'e1', transactionId: null, status: 'not_restored', reason: 'RECEIPT_EXPENSE_EXPIRED' },
      ],
    });
    render(<ReceiptTrashSection />);

    const [rowOfR1] = await screen.findAllByTestId('receipt-trash-row');
    fireEvent.click(within(rowOfR1).getByRole('button', { name: 'restore' }));

    const notice = await screen.findByRole('status');
    expect(within(notice).getByText('restored')).toBeTruthy();
    expect(within(notice).getByText('expenseNotRestored: [RECEIPT_EXPENSE_EXPIRED]')).toBeTruthy();
    expect(within(notice).getByText('statementBack')).toBeTruthy();
    expect(within(notice).queryByText('expenseBack')).toBeNull();
    expect(api.restoreReceipt).toHaveBeenCalledWith('r1');
  });

  it('asks before deleting for good, then deletes the selected ones', async () => {
    api.fetchReceiptTrash.mockResolvedValue(page([row('r1'), row('r2')]));
    api.purgeReceipt.mockResolvedValue(undefined);
    render(<ReceiptTrashSection />);

    const boxes = await screen.findAllByRole('checkbox');
    fireEvent.click(boxes[0]);
    fireEvent.click(boxes[1]);
    fireEvent.click(screen.getAllByRole('button', { name: 'delete' })[0]);

    const dialog = await screen.findByRole('dialog');
    expect(api.purgeReceipt).not.toHaveBeenCalled();
    expect(within(dialog).getByText('confirmDeleteMessage')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'confirmDelete' }));

    await waitFor(() => expect(api.purgeReceipt).toHaveBeenCalledTimes(2));
    expect(api.purgeReceipt.mock.calls.map(call => call[0]).sort()).toEqual(['r1', 'r2']);
  });

  it('empties the receipts trash only after the question is answered', async () => {
    api.fetchReceiptTrash.mockResolvedValue(page([row('r1')]));
    api.emptyReceiptTrash.mockResolvedValue(1);
    render(<ReceiptTrashSection />);

    fireEvent.click(await screen.findByRole('button', { name: 'emptyReceiptTrash' }));
    expect(api.emptyReceiptTrash).not.toHaveBeenCalled();
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'confirmEmpty' }));

    await waitFor(() => expect(api.emptyReceiptTrash).toHaveBeenCalledTimes(1));
    // The toast says how many went, from the server's answer.
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('emptied: 1'));
  });

  describe('a bulk action that fails on the third receipt', () => {
    const three = () => page([row('r1'), row('r2'), row('r3')]);
    const selectAll = async () => {
      for (const box of await screen.findAllByRole('checkbox')) fireEvent.click(box);
    };

    it('reads the list again after a delete that stopped halfway, and says it failed', async () => {
      api.fetchReceiptTrash.mockResolvedValueOnce(three()).mockResolvedValue(page([row('r3')]));
      api.purgeReceipt
        .mockResolvedValueOnce(undefined)
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error('network'));
      render(<ReceiptTrashSection />);
      await selectAll();
      fireEvent.click(screen.getAllByRole('button', { name: 'delete' })[0]);
      fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'confirmDelete' }));

      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('deleteFailed: network'));
      // The first two are gone: the list is read again, so a retry does not meet them.
      await waitFor(() => expect(api.fetchReceiptTrash).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(screen.getAllByTestId('receipt-trash-row')).toHaveLength(1));
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('keeps the notices of the receipts restored before the failure, and reads the list again', async () => {
      api.fetchReceiptTrash.mockResolvedValueOnce(three()).mockResolvedValue(page([row('r3')]));
      const back = (id: string) => ({
        id,
        statementRestored: false,
        transactionId: `row-${id}`,
        expenses: [{ auditEventId: `e-${id}`, transactionId: `row-${id}`, status: 'restored' }],
      });
      api.restoreReceipt
        .mockResolvedValueOnce(back('r1'))
        .mockResolvedValueOnce(back('r2'))
        .mockRejectedValueOnce(new Error('network'));
      render(<ReceiptTrashSection />);
      await selectAll();
      fireEvent.click(screen.getAllByRole('button', { name: 'restore' })[0]);

      await waitFor(() => expect(toast.error).toHaveBeenCalled());
      expect(await screen.findAllByRole('status')).toHaveLength(2);
      expect(screen.getAllByText('expenseBack')).toHaveLength(2);
      await waitFor(() => expect(api.fetchReceiptTrash).toHaveBeenCalledTimes(2));
    });
  });
});
