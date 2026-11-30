import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pasteKey, smsPasteApi } from './sms-paste-api';

const remove = vi.hoisted(() => vi.fn());
vi.mock('@/app/lib/api', () => ({ default: { delete: remove } }));

const failure = (status: number) =>
  Object.assign(new Error(`status ${status}`), { isAxiosError: true, response: { status } });

describe('smsPasteApi.undo', () => {
  beforeEach(() => remove.mockReset());

  it('deletes the document for good', async () => {
    remove.mockResolvedValue({});
    await smsPasteApi.undo('statement-1');
    expect(remove).toHaveBeenCalledWith('/statements/statement-1', { params: { permanent: true } });
  });

  it('counts a document already gone as taken back, and still fails on anything else', async () => {
    remove.mockRejectedValueOnce(failure(404)).mockRejectedValueOnce(failure(409));
    await expect(smsPasteApi.undo('gone')).resolves.toBeUndefined();
    await expect(smsPasteApi.undo('locked')).rejects.toThrow('status 409');
  });
});

describe('pasteKey', () => {
  it('works without crypto.randomUUID, as on a plain-http server', () => {
    const original = crypto.randomUUID;
    Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true });
    try {
      expect(pasteKey()).not.toBe(pasteKey());
    } finally {
      Object.defineProperty(crypto, 'randomUUID', { value: original, configurable: true });
    }
  });
});
