import { useSyncExternalStore } from 'react';

/**
 * The statement whose columns are being chosen. Kept outside the list row that
 * asked: the list refreshes and the old row goes while the wizard is still open.
 */
let current: string | null = null;
const listeners = new Set<() => void>();

export function setChoosingColumns(statementId: string | null): void {
  current = statementId;
  for (const listener of listeners) {
    listener();
  }
}

export function useChoosingColumns(): string | null {
  return useSyncExternalStore(
    listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
    () => null,
  );
}
