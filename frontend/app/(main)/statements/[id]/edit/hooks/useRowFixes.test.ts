import { toast } from 'react-hot-toast';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ put: vi.fn(), post: vi.fn() }));
const invalidate = vi.hoisted(() => vi.fn());
vi.mock('@/app/lib/api', () => ({ default: api }));
vi.mock('react-hot-toast', () => ({ toast: { error: vi.fn() } }));
vi.mock('@/app/lib/invalidate-document-lists', () => ({ invalidateFinancialData: invalidate }));
vi.mock('@/app/lib/query-fn-schema', () => ({
  checkContract: vi.fn(async (_name: string, data: unknown) => data),
}));

import type { Transaction } from '../editHelpers';
import { useRowFixes } from './useRowFixes';

const values = {
  transactionDate: '2026-11-03',
  counterpartyName: 'ACME Store',
  paymentPurpose: '',
  amount: -15,
};
const row = { id: 'row-1' } as Transaction;

// #1384: a row fixed in the editor reached Review, the lists and the dashboard only after 30 s.
describe('useRowFixes', () => {
  beforeEach(() => {
    api.put.mockReset().mockResolvedValue({ data: {} });
    api.post.mockReset().mockResolvedValue({ data: {} });
    invalidate.mockReset();
  });

  it('refreshes every figure after a row is added', async () => {
    const reload = vi.fn(async () => undefined);
    const ok = await useRowFixes('st-1', reload, 'failed').saveRow(null, values);

    expect(ok).toBe(true);
    expect(api.post).toHaveBeenCalledWith('/statements/st-1/rows', expect.anything());
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  // The edit is on the server even when the recheck after it fails.
  it('refreshes after an edit that saved though the recheck failed', async () => {
    api.post.mockRejectedValue(new Error('recheck down'));
    const ok = await useRowFixes('st-1', vi.fn(async () => undefined), 'failed').saveRow(
      row,
      values,
    );

    expect(ok).toBe(false);
    expect(api.put).toHaveBeenCalled();
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  // A row money was paid back for keeps its amount: the toast says so, not just "failed".
  it("shows the server's reason when an edit is refused", async () => {
    const reason = 'Unlink it first to change its amount';
    api.put.mockRejectedValue({
      isAxiosError: true,
      message: 'Request failed with status code 409',
      response: { status: 409, data: { error: { code: 'NOT_A_KNOWN_CODE', message: reason } } },
    });
    await useRowFixes('st-1', vi.fn(async () => undefined), 'failed').saveRow(row, values);

    expect(toast.error).toHaveBeenLastCalledWith(reason);
  });

  it('refreshes after a row is deleted', async () => {
    await useRowFixes('st-1', vi.fn(async () => undefined), 'failed').afterDelete();

    expect(invalidate).toHaveBeenCalledTimes(1);
  });
});
