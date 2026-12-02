import { describe, expect, it } from 'vitest';
import {
  FIRST_SYNC_POLL_MS,
  FIRST_SYNC_RETRY_POLL_MS,
  FIRST_SYNC_WINDOW_MS,
  firstSyncPollInterval,
  isUnsynced,
  walletsPollInterval,
} from './first-sync';

const CREATED = Date.parse('2026-12-02T10:00:00Z');
const wallet = {
  kind: 'onchain',
  lastSyncedAt: null,
  lastSyncError: null,
  createdAt: new Date(CREATED).toISOString(),
};
const at = (afterMs: number) => CREATED + afterMs;

describe('polling for the first sync', () => {
  it('asks often while the first read runs', () => {
    expect(firstSyncPollInterval(wallet, at(1000))).toBe(FIRST_SYNC_POLL_MS);
  });

  it('asks less often after a failed read, for the retry that may still succeed', () => {
    const failed = { ...wallet, lastSyncError: 'rate limited' };

    expect(firstSyncPollInterval(failed, at(90_000))).toBe(FIRST_SYNC_RETRY_POLL_MS);
  });

  it('stops after the window, leaving the wallet as not synced yet', () => {
    expect(firstSyncPollInterval(wallet, at(FIRST_SYNC_WINDOW_MS - 1))).toBe(FIRST_SYNC_POLL_MS);
    expect(firstSyncPollInterval(wallet, at(FIRST_SYNC_WINDOW_MS))).toBe(false);
    expect(
      firstSyncPollInterval({ ...wallet, lastSyncError: 'x' }, at(FIRST_SYNC_WINDOW_MS)),
    ).toBe(false);
    expect(isUnsynced(wallet)).toBe(true);
  });

  it('never asks about a synced, manual or oddly dated wallet', () => {
    expect(firstSyncPollInterval({ ...wallet, lastSyncedAt: '2026-12-02T10:00:05Z' }, at(1000))).toBe(
      false,
    );
    expect(firstSyncPollInterval({ ...wallet, kind: 'manual' }, at(1000))).toBe(false);
    expect(firstSyncPollInterval({ ...wallet, createdAt: 'not a date' }, at(1000))).toBe(false);
    expect(firstSyncPollInterval(wallet, at(-5000))).toBe(false);
  });

  it('takes the soonest of several wallets, or none', () => {
    const failed = { ...wallet, lastSyncError: 'x' };

    expect(walletsPollInterval([failed, wallet], at(1000))).toBe(FIRST_SYNC_POLL_MS);
    expect(walletsPollInterval([failed], at(1000))).toBe(FIRST_SYNC_RETRY_POLL_MS);
    expect(walletsPollInterval([], at(1000))).toBe(false);
    expect(walletsPollInterval(undefined, at(1000))).toBe(false);
  });
});
