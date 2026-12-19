'use client';

import { useSyncExternalStore } from 'react';

/** Statements uploaded in this tab that are still waiting to be asked which account they are. */
const KEEP_MS = 15 * 60 * 1000;

type Entry = { id: string; at: number };

const NONE: string[] = [];
let entries: Entry[] = [];
let snapshot: string[] = NONE;
const listeners = new Set<() => void>();

function emit(next: Entry[]): void {
  entries = next;
  snapshot = next.length > 0 ? next.map(entry => entry.id) : NONE;
  for (const listener of listeners) {
    listener();
  }
}

/** Remembers the statements an upload just created. */
export function rememberUploadedStatements(ids: string[]): void {
  const now = Date.now();
  const fresh = entries.filter(entry => now - entry.at < KEEP_MS && !ids.includes(entry.id));
  emit([...fresh, ...ids.map(id => ({ id, at: now }))]);
}

/** The person answered, or said "decide later": stop asking about the statement. */
export function forgetUploadedStatement(id: string): void {
  if (entries.some(entry => entry.id === id)) {
    emit(entries.filter(entry => entry.id !== id));
  }
}

export function useUploadedStatementIds(): string[] {
  return useSyncExternalStore(
    listener => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => snapshot,
    () => NONE,
  );
}
