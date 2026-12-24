'use client';

import { useState } from 'react';

/**
 * Whether `value` has changed since `open` last turned true: a form's unsaved
 * edits, measured against what it held when it opened (a reset on close does
 * not count). Compared as JSON, so plain form data only.
 */
export function useDirtySince(open: boolean, value: unknown): boolean {
  const [opened, setOpened] = useState<string | null>(null);
  const current = open ? JSON.stringify(value) : null;
  if (open && opened === null) {
    setOpened(current);
  } else if (!open && opened !== null) {
    setOpened(null);
  }
  return open && opened !== null && current !== opened;
}
