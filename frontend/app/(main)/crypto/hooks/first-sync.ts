import { useEffect, useRef } from 'react';

export const FIRST_SYNC_POLL_MS = 5000;

/** An address wallet whose first sync has neither finished nor recorded a failure. */
export const isWaitingForFirstSync = (wallet: {
  kind: string;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
}): boolean => wallet.kind === 'onchain' && !(wallet.lastSyncedAt || wallet.lastSyncError);

/** When the last waiting wallet has been read, its figures are new: refresh the rest. */
export function useRefreshWhenFirstSyncEnds(waiting: boolean, refresh: () => unknown): void {
  const wasWaiting = useRef(false);
  useEffect(() => {
    if (wasWaiting.current && !waiting) refresh();
    wasWaiting.current = waiting;
  }, [waiting, refresh]);
}
