'use client';

import { useCallback, useState } from 'react';
import type { Booking, BookingDrafts } from '../PaymentAccounts';

/** The account choices of the edit form, waiting for Save. */
export function useBookingDrafts() {
  const [drafts, setDrafts] = useState<BookingDrafts>({});
  const onDraft = useCallback(
    (paymentId: string, draft: BookingDrafts[string]) =>
      setDrafts(prev => ({ ...prev, [paymentId]: draft })),
    [],
  );
  const reset = useCallback(() => setDrafts({}), []);
  const all = Object.values(drafts);
  return {
    bookings: all.filter((draft): draft is Booking => typeof draft === 'object' && draft !== null),
    incomplete: all.includes('incomplete'),
    onDraft,
    reset,
  };
}
