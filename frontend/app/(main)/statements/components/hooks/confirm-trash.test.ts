import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiResponse } from '@/app/test/api-response';
import { confirmTrash } from './confirm-trash';

const get = vi.fn();
vi.mock('@/app/lib/api', () => ({
  default: { get: (...args: unknown[]) => get(...args) },
}));

const text = {
  confirmDelete: { value: 'Move {count} selected item(s) to trash?' },
  confirmDeleteCopies: { value: '{count} row(s) in other documents copy rows of these.' },
};

describe('confirmTrash', () => {
  beforeEach(() => {
    get.mockReset();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });

  it('asks once for the copies outside the whole selection', async () => {
    get.mockResolvedValue(apiResponse({ copies: 3 }));

    await confirmTrash([{ id: 'january' }, { id: 'february' }], text);

    // February's copies of January's rows go to the trash too: the server leaves them out.
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith('/statements/january/copies', {
      params: { with: 'february' },
    });
    expect(window.confirm).toHaveBeenCalledWith(
      'Move 2 selected item(s) to trash?\n\n3 row(s) in other documents copy rows of these.',
    );
  });

  it('asks the plain question when nothing copies them', async () => {
    get.mockResolvedValue(apiResponse({ copies: 0 }));

    await confirmTrash([{ id: 'january' }], text);

    expect(window.confirm).toHaveBeenCalledWith('Move 1 selected item(s) to trash?');
  });

  it('still asks when the count cannot be read, and skips scanned receipts', async () => {
    get.mockRejectedValue(new Error('offline'));

    const confirmed = await confirmTrash(
      [{ id: 'january' }, { id: 'receipt-scan', source: 'scan' }],
      text,
    );

    expect(confirmed).toBe(true);
    expect(get).toHaveBeenCalledTimes(1);
    expect(window.confirm).toHaveBeenCalledWith('Move 2 selected item(s) to trash?');
  });
});
