import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { submitManualExpense } from './manual-expense-submit';

const post = vi.hoisted(() => vi.fn());
const queued = vi.hoisted(() => vi.fn());
vi.mock('@/app/lib/api', () => ({ default: { post } }));
vi.mock('@/app/lib/offline/offline-queue', () => ({
  enqueue: queued,
  indexedDbStore: {},
  isOfflineStoreAvailable: () => true,
}));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn() } }));

const merchant = 'ACME Store';
const payload = {
  draft: {
    amount: ' 12.50 ',
    currency: 'EUR',
    merchant,
    description: '',
    categoryId: 'category-1',
    walletId: 'wallet-1',
  },
  date: '2026-01-15',
  files: [],
  allowDuplicates: false,
} as unknown as Parameters<typeof submitManualExpense>[0];
const messages = { created: 'created', failed: 'failed', savedOffline: 'saved' };
const online = (value: boolean) =>
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(value);

describe('submitManualExpense', () => {
  beforeEach(() => {
    post.mockReset().mockResolvedValue({});
    queued.mockReset();
  });
  afterEach(() => vi.restoreAllMocks());

  it('posts once, to the one endpoint there is', async () => {
    online(true);
    const refresh = vi.fn(async () => undefined);

    await submitManualExpense(payload, 'tax-1', refresh, messages);

    expect(post.mock.calls.map(call => call[0])).toEqual(['/statements/manual-expense']);
    expect(refresh).toHaveBeenCalledOnce();
    expect(queued).not.toHaveBeenCalled();
  });

  it('keeps the expense on the device when there is no network', async () => {
    online(false);

    await submitManualExpense(payload, 'tax-1', vi.fn(), messages);

    expect(post).not.toHaveBeenCalled();
    expect(queued.mock.calls[0]?.[1]).toMatchObject({
      kind: 'manual-expense',
      fields: { amount: '12.50', merchant, walletId: 'wallet-1', taxRateId: 'tax-1' },
    });
  });

  it('says it failed when the server refuses', async () => {
    online(true);
    post.mockRejectedValue(new Error('400'));

    await expect(submitManualExpense(payload, '', vi.fn(), messages)).rejects.toThrow('failed');
  });
});
