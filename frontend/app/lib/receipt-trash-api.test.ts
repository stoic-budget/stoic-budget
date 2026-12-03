import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiResponse } from '@/app/test/api-response';
import {
  emptyReceiptTrash,
  fetchReceiptTrash,
  purgeReceipt,
  restoreReceipt,
} from './receipt-trash-api';

const client = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn() }));
vi.mock('@/app/lib/api', () => ({ default: client }));

const ID = '11111111-1111-4111-8111-111111111111';

describe('receipt trash api', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('reads a page of the trash', async () => {
    client.get.mockResolvedValue(apiResponse({ receipts: [], total: 0, limit: 30, offset: 60 }));
    expect(await fetchReceiptTrash(30, 60)).toEqual({ receipts: [], total: 0, limit: 30, offset: 60 });
    expect(client.get).toHaveBeenCalledWith('/receipts/trash', { params: { limit: 30, offset: 60 } });
  });

  it('restores a receipt and answers what became of its expense', async () => {
    const answer = {
      id: ID,
      statementRestored: false,
      transactionId: null,
      expenses: [
        { auditEventId: 'e1', transactionId: null, status: 'not_restored', reason: 'RECEIPT_EXPENSE_EXPIRED' },
      ],
    };
    client.post.mockResolvedValue(apiResponse(answer));
    expect(await restoreReceipt(ID)).toEqual(answer);
    expect(client.post).toHaveBeenCalledWith(`/receipts/${ID}/restore`);
  });

  it('rejects an answer that is not the contract (outside production)', async () => {
    client.post.mockResolvedValue(apiResponse({ id: ID }));
    await expect(restoreReceipt(ID)).rejects.toThrow();
  });

  it('deletes one for good, and empties the trash', async () => {
    client.delete.mockResolvedValueOnce(apiResponse(undefined));
    await purgeReceipt(ID);
    expect(client.delete).toHaveBeenCalledWith(`/receipts/trash/${ID}`);

    client.delete.mockResolvedValueOnce(apiResponse({ purged: 3 }));
    expect(await emptyReceiptTrash()).toBe(3);
    expect(client.delete).toHaveBeenLastCalledWith('/receipts/trash');
  });
});
