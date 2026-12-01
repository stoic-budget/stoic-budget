// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mapReceiptToStatement } from '../receipt-document-mapping';
import { confirmDocumentsDelete, deleteDocument } from './document-delete';

const { del } = vi.hoisted(() => ({ del: vi.fn(async () => ({ data: null })) }));
vi.mock('@/app/lib/api', () => ({ default: { delete: del } }));

const TEXT = {
  confirmDelete: 'Move {count} selected item(s) to trash?',
  expensesGo: 'The expense goes with it ({count}).',
  askExpenses: 'Delete the expenses of {count} older receipt(s) too?',
};

/** An e-mailed receipt from ACME Store, approved. */
const receipt = (id: string, fields: { transactionId?: string; createdTransaction?: boolean | null }) =>
  mapReceiptToStatement({
    id,
    source: 'imap',
    subject: 'ACME Store - Wireless Buds',
    sender: 'shop@example.com',
    receivedAt: '2026-11-10T10:00:00.000Z',
    status: 'approved',
    parsedData: { amount: 25, currency: 'EUR', vendor: 'ACME Store', date: '2026-11-10' },
    ...fields,
  })!;

const booked = receipt('r-booked', { transactionId: 'tx-1', createdTransaction: true });
const attached = receipt('r-attached', { transactionId: 'tx-2', createdTransaction: false });
const older = receipt('r-older', { transactionId: 'tx-3', createdTransaction: null });

afterEach(() => {
  vi.restoreAllMocks();
  del.mockClear();
});

describe('deleting documents with the expenses their receipts booked', () => {
  it('says plainly that the booked expense goes, and does not ask about attached rows', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);

    expect(confirmDocumentsDelete([booked, attached], TEXT)).toEqual({ withExpense: false });

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm).toHaveBeenCalledWith(
      'Move 2 selected item(s) to trash?\n\nThe expense goes with it (1).',
    );
  });

  it('asks about an older receipt and sends the answer with its delete only', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);

    const answer = confirmDocumentsDelete([older, attached], TEXT);

    expect(confirm).toHaveBeenLastCalledWith('Delete the expenses of 1 older receipt(s) too?');
    expect(answer).toEqual({ withExpense: true });
    await deleteDocument(older, true);
    await deleteDocument(attached, true);
    expect(del).toHaveBeenNthCalledWith(1, '/receipts/r-older', {
      params: { withExpense: true },
    });
    expect(del).toHaveBeenNthCalledWith(2, '/receipts/r-attached', undefined);
  });

  it('keeps the older expense when the second question is declined, and stops on the first', () => {
    vi.spyOn(window, 'confirm').mockReturnValueOnce(true).mockReturnValueOnce(false);
    expect(confirmDocumentsDelete([older], TEXT)).toEqual({ withExpense: false });

    vi.spyOn(window, 'confirm').mockReturnValue(false);
    expect(confirmDocumentsDelete([booked], TEXT)).toBeNull();
  });
});
