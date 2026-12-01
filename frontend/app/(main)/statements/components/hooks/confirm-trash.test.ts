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

  it('says how many rows elsewhere copy the rows going to the trash', async () => {
    get.mockImplementation(async (url: string) =>
      apiResponse({ copies: url === '/statements/january/copies' ? 3 : 1 }),
    );

    await confirmTrash([{ id: 'january' }, { id: 'february' }], text);

    expect(window.confirm).toHaveBeenCalledWith(
      'Move 2 selected item(s) to trash?\n\n4 row(s) in other documents copy rows of these.',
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
