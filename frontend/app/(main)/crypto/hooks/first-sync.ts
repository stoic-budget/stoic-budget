import { useEffect, useRef } from 'react';

export const FIRST_SYNC_POLL_MS = 5000;
/** After a failed first read the queue tries again a minute later: look less often. */
export const FIRST_SYNC_RETRY_POLL_MS = 15_000;
/** Past this, a wallet that never synced is left as "Not synced yet" and the page stops asking. */
export const FIRST_SYNC_WINDOW_MS = 10 * 60 * 1000;

interface SyncState {
  kind: string;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
  createdAt: string;
}

/** An address wallet that has never been read. */
export const isUnsynced = (wallet: SyncState): boolean =>
  wallet.kind === 'onchain' && !wallet.lastSyncedAt;

/**
 * How long to wait before asking again about one wallet: soon while its first read
 * is running, later once that read failed (a retry may still succeed), never once
 * it has synced or has been waiting longer than the window.
 */
export function firstSyncPollInterval(wallet: SyncState, now: number): number | false {
  const age = now - Date.parse(wallet.createdAt);
  if (!(isUnsynced(wallet) && age >= 0 && age < FIRST_SYNC_WINDOW_MS)) return false;
  return wallet.lastSyncError ? FIRST_SYNC_RETRY_POLL_MS : FIRST_SYNC_POLL_MS;
}

/** The soonest any wallet needs asking about, or false when none does. */
export function walletsPollInterval(wallets: SyncState[] | undefined, now: number): number | false {
  const waits = (wallets ?? []).flatMap(wallet => {
    const wait = firstSyncPollInterval(wallet, now);
    return wait === false ? [] : [wait];
  });
  return waits.length > 0 ? Math.min(...waits) : false;
}

/**
 * When the last wallet still being polled has finished (read, or given up on), its
 * figures are new: refresh the rest. A wallet stuck past its window does not count
 * as waiting, or one stale wallet would hide every later finish.
 */
export function useRefreshWhenFirstSyncEnds(
  wallets: SyncState[] | undefined,
  refresh: () => unknown,
): void {
  const wasPolling = useRef(false);
  useEffect(() => {
    const polling = walletsPollInterval(wallets, Date.now()) !== false;
    if (wasPolling.current && !polling) refresh();
    wasPolling.current = polling;
  }, [wallets, refresh]);
}
