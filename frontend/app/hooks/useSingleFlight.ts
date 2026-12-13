'use client';

import { useCallback, useRef } from 'react';

/**
 * Runs `run` once at a time: a call made while the last one is still on its way
 * is dropped. A mutation's `isPending` disables a button only after the next
 * render, so a double click otherwise sends the request twice (#1369).
 */
export function useSingleFlight<A extends unknown[]>(
  run: (...args: A) => Promise<void>,
): (...args: A) => Promise<void> {
  const inFlight = useRef(false);
  return useCallback(
    async (...args: A) => {
      if (inFlight.current) return;
      inFlight.current = true;
      try {
        await run(...args);
      } finally {
        inFlight.current = false;
      }
    },
    [run],
  );
}
