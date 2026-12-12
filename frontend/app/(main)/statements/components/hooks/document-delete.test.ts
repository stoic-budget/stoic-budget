// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mapReceiptToStatement } from '../receipt-document-mapping';
import { deleteDocument, planDocumentsDelete } from './document-delete';

const { del } = vi.hoisted(() => ({ del: vi.fn(async () => ({ data: null })) }));
vi.mock('@/app/lib/api', () => ({ default: { delete: del } }));

/** An e-mailed receipt from ACME Store, approved. */
const receipt = (id: string, fields: { transactionId?: string; createdTransaction?: boolean | null }) =>
  mapReceiptToStatement(
  {
    id,
    source: 'imap',
    subject: 'ACME Store - Wireless Buds',
    sender: 'shop@example.com',
    receivedAt: '2026-11-10T10:00:00.000Z',
    status: 'approved',
    parsedData: { amount: 25, currency: 'EUR', vendor: 'ACME Store', date: '2026-11-10' },
    ...fields,
  },
  'EUR',
  )!;

const booked = receipt('r-booked', { transactionId: 'tx-1', createdTransaction: true });
const attached = receipt('r-attached', { transactionId: 'tx-2', createdTransaction: false });
const older = receipt('r-older', { transactionId: 'tx-3', createdTransaction: null });

afterEach(() => {
  del.mockClear();
});

describe('deleting documents with the expenses their receipts booked', () => {
  it('counts the booked expenses and the older receipts that get a choice', () => {
    expect(planDocumentsDelete([booked, attached, older])).toMatchObject({
      booked: 1,
      older: 1,
    });
    expect(planDocumentsDelete([attached])).toMatchObject({ booked: 0, older: 0 });
  });

  it("sends the answer with an older receipt's delete only", async () => {
    await deleteDocument(older, true);
    await deleteDocument(booked, true);
    await deleteDocument(older, false);

    expect(del).toHaveBeenNthCalledWith(1, '/receipts/r-older', {
      params: { withExpense: true },
    });
    expect(del).toHaveBeenNthCalledWith(2, '/receipts/r-booked', undefined);
    expect(del).toHaveBeenNthCalledWith(3, '/receipts/r-older', undefined);
  });
});
