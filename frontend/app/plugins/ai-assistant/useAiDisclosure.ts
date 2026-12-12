'use client';

import { useState } from 'react';
import { useMarkPageHintsSeen } from '@/app/components/page-hints/useMarkPageHintsSeen';
import { useAuth } from '@/app/hooks/useAuth';

/** The key under `users.page_hints_seen`; raise the version to warn everyone once more. */
const KEY = 'aiDisclosure';
const VERSION = 1;

/**
 * The first prompt a person sends out waits for their yes: the data leaves for
 * an outside provider. The yes is kept on their account. Cancel keeps nothing,
 * so the next card asks again. A user record without the map asks too.
 */
export function useAiDisclosure() {
  const { user } = useAuth();
  const markSeen = useMarkPageHintsSeen();
  const [pending, setPending] = useState<(() => void) | null>(null);
  const accepted = (user?.pageHintsSeen?.[KEY] ?? 0) >= VERSION;

  return {
    asking: pending !== null,
    guard: (send: () => void) => {
      if (accepted) {
        send();
      } else {
        setPending(() => send);
      }
    },
    accept: () => {
      markSeen(KEY, VERSION);
      pending?.();
    },
    cancel: () => setPending(null),
  };
}
