import { useSyncExternalStore } from 'react';

/**
 * How many receipts are in the trash, shared between the Receipts section and the
 * files list below it: the files list must not say "Trash is empty" while the
 * section above it lists receipts.
 */
let count = 0;
const listeners = new Set<() => void>();

export function setReceiptTrashCount(next: number): void {
  if (next === count) return;
  count = next;
  for (const listener of listeners) listener();
}

export function useReceiptTrashCount(): number {
  return useSyncExternalStore(
    listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => count,
    () => 0,
  );
}
