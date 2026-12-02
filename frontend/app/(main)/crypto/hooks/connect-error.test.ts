import { describe, expect, it } from 'vitest';
import { connectRefusalMessage, resolveConnectError } from './connect-error';
import { FIRST_SYNC_POLL_MS, isWaitingForFirstSync } from './first-sync';

const failure = (status: number, code: string) => ({
  isAxiosError: true,
  response: { status, data: { error: { code } } },
});

describe('connect errors', () => {
  it('keeps a duplicate address apart from a refusal on the merits', () => {
    expect(resolveConnectError(failure(409, 'CRYPTO_ADDRESS_ALREADY_CONNECTED'))).toBe('duplicate');
    expect(resolveConnectError(failure(409, 'CRYPTO_ADDRESS_OVERLAPS_WALLET'))).toBe('refused');
    expect(resolveConnectError(failure(400, 'CRYPTO_EXTENDED_KEY_LIMIT'))).toBe('refused');
    expect(resolveConnectError(failure(500, 'INTERNAL'))).toBe('failed');
    expect(connectRefusalMessage(failure(409, 'CRYPTO_ADDRESS_ALREADY_CONNECTED'))).toBeNull();
  });
});

describe('waiting for the first sync', () => {
  const wallet = { kind: 'onchain', lastSyncedAt: null, lastSyncError: null };

  it('waits only for an address wallet that has neither synced nor failed', () => {
    expect(isWaitingForFirstSync(wallet)).toBe(true);
    expect(isWaitingForFirstSync({ ...wallet, lastSyncedAt: '2026-12-02T10:00:00Z' })).toBe(false);
    expect(isWaitingForFirstSync({ ...wallet, lastSyncError: 'rate limited' })).toBe(false);
    expect(isWaitingForFirstSync({ ...wallet, kind: 'manual' })).toBe(false);
    expect(FIRST_SYNC_POLL_MS).toBeGreaterThan(0);
  });
});
