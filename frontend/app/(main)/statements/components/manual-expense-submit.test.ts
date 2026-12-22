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
const toastError = vi.hoisted(() => vi.fn());
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: toastError } }));

const merchant = 'ACME Store';
const workspaceId = 'workspace-1';
const receipt = new File(['x'], 'receipt.png', { type: 'image/png' });
vi.mock('@/app/lib/open-workspace', () => ({ readOpenWorkspaceId: () => 'workspace-1' }));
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
  files: [receipt],
  allowDuplicates: false,
} as unknown as Parameters<typeof submitManualExpense>[0];
const messages = {
  created: 'created',
  failed: 'failed',
  savedOffline: 'saved',
  goalNotLinked: 'not linked',
};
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
    expect((post.mock.calls[0]?.[1] as FormData).getAll('files')).toHaveLength(1);
    expect(refresh).toHaveBeenCalledOnce();
    expect(queued).not.toHaveBeenCalled();
  });

  it('tells the server only when the money came in', async () => {
    online(true);
    await submitManualExpense(payload, 'tax-1', vi.fn(), messages);
    await submitManualExpense({ ...payload, direction: 'in' }, 'tax-1', vi.fn(), messages);

    const sent = post.mock.calls.map(call => (call[1] as FormData).get('direction'));
    expect(sent).toEqual([null, 'in']);
  });

  it('keeps the expense on the device when there is no network', async () => {
    online(false);

    await submitManualExpense(payload, 'tax-1', vi.fn(), messages);

    expect(post).not.toHaveBeenCalled();
    expect(queued.mock.calls[0]?.[1]).toMatchObject({
      kind: 'manual-expense',
      workspaceId,
      files: [receipt],
      fields: { amount: '12.50', merchant, walletId: 'wallet-1', taxRateId: 'tax-1' },
    });
  });

  it('refuses offline what the server would refuse for its attachments', async () => {
    online(false);
    const files = Array.from({ length: 6 }, () => receipt);

    await expect(submitManualExpense({ ...payload, files }, '', vi.fn(), messages)).rejects.toThrow(
      'failed',
    );
    expect(queued).not.toHaveBeenCalled();
  });

  it('says it failed when the server refuses', async () => {
    online(true);
    post.mockRejectedValue(new Error('400'));

    await expect(submitManualExpense(payload, '', vi.fn(), messages)).rejects.toThrow('failed');
  });

  it("sends a goal's expense with the goal, and says when it could not be linked", async () => {
    online(true);
    post.mockResolvedValue({ data: { goalLinked: false } });
    const forGoal = { ...payload, draft: { ...payload.draft, goalId: 'goal-1' } };

    await submitManualExpense(forGoal, '', vi.fn(), messages);

    expect((post.mock.calls[0]?.[1] as FormData).get('goalId')).toBe('goal-1');
    expect(toastError).toHaveBeenCalledWith('not linked');
  });
});
