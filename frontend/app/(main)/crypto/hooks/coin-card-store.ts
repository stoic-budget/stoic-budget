'use client';

import { useSyncExternalStore } from 'react';

/**
 * The coin whose card is open. A holdings row and a ticker in the "no price" notice open the
 * same card, which the page renders once: a store keeps the page itself from carrying it.
 */
let openAsset: string | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Opens the card of `asset`; null closes it. */
export function openCoinCard(asset: string | null): void {
  openAsset = asset;
  for (const listener of listeners) listener();
}

export function useOpenCoinCard(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => openAsset,
    () => null,
  );
}
