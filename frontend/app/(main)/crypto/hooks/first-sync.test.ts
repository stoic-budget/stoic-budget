import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  FIRST_SYNC_POLL_MS,
  FIRST_SYNC_RETRY_POLL_MS,
  FIRST_SYNC_WINDOW_MS,
  firstSyncPollInterval,
  isUnsynced,
  useRefreshWhenFirstSyncEnds,
  walletsPollInterval,
} from './first-sync';

const CREATED = Date.parse('2026-12-02T10:00:00Z');
const wallet: {
  kind: string;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
  createdAt: string;
} = {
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

describe('refreshing when the first sync ends', () => {
  const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
  const stuck = { ...wallet, createdAt: ago(FIRST_SYNC_WINDOW_MS + 60_000) };
  const fresh = { ...wallet, createdAt: ago(1000) };

  it('refreshes when a wallet finishes, though an older one is stuck unread', () => {
    const refresh = vi.fn();
    const { rerender } = renderHook(({ wallets }) => useRefreshWhenFirstSyncEnds(wallets, refresh), {
      initialProps: { wallets: [stuck, fresh] },
    });
    expect(refresh).not.toHaveBeenCalled();

    rerender({ wallets: [stuck, { ...fresh, lastSyncedAt: new Date().toISOString() }] });

    expect(isUnsynced(stuck)).toBe(true);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('waits through a failed attempt (the queue retries) and refreshes when the retry succeeds', () => {
    const refresh = vi.fn();
    const { rerender } = renderHook(({ wallets }) => useRefreshWhenFirstSyncEnds(wallets, refresh), {
      initialProps: { wallets: [fresh] },
    });

    rerender({ wallets: [{ ...fresh, lastSyncError: 'rate limited' }] });
    expect(refresh).not.toHaveBeenCalled();

    rerender({ wallets: [{ ...fresh, lastSyncedAt: new Date().toISOString() }] });
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
