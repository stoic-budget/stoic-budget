import { useSyncExternalStore } from 'react';

/**
 * How many receipts are in the trash, shared between the Receipts section and the
 * files list below it: the files list must not say "Trash is empty" while the
 * section above it lists receipts.
 */
let count = 0;
let files = 0;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function setReceiptTrashCount(next: number): void {
  if (next === count) return;
  count = next;
  for (const listener of listeners) listener();
}

/** How many files (statements, tables) are in the trash, as the files list below knows it. */
export function setFilesTrashCount(next: number): void {
  if (next === files) return;
  files = next;
  for (const listener of listeners) listener();
}

export function useReceiptTrashCount(): number {
  return useSyncExternalStore(
    subscribe,
    () => count,
    () => 0,
  );
}

export function useFilesTrashCount(): number {
  return useSyncExternalStore(
    subscribe,
    () => files,
    () => 0,
  );
}
