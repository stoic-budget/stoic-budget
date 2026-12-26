'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { amountScaleOf } from '@/app/lib/currency';
import { fetchExchangeRate } from '@/app/lib/exchange-rate';
import { queryKeys } from '@/app/lib/query-keys';

export interface AccountAmount {
  /** The account's currency when it is not the bill's; null when no second amount is needed. */
  currency: string | null;
  text: string;
  setText: (text: string) => void;
  /** What to send: undefined when not needed, not a positive number while it is missing. */
  value: number | undefined;
}

/**
 * What reached an account kept in another currency than the bill. Filled from the rate of the
 * payment's day and open to correction: the bank's own rate is what counts.
 */
export function useAccountAmount({
  wallet,
  billCurrency,
  net,
  date,
  booked,
}: {
  wallet: { currency: string } | undefined;
  billCurrency: string;
  net: number;
  date: string;
  /** What is booked already: shown as it is, for an account in that currency. */
  booked?: { currency: string; amount: string };
}): AccountAmount {
  const workspaceId = useWorkspaceId();
  const from = billCurrency.toUpperCase();
  const to = wallet?.currency.toUpperCase() ?? from;
  const currency = to === from ? null : to;
  const [typed, setTyped] = useState<{ currency: string; text: string } | null>(null);
  const kept = booked && booked.currency === currency ? booked.amount : null;

  const rate = useQuery({
    queryKey: queryKeys.exchangeRate({ workspaceId, from, to, date }),
    queryFn: () => fetchExchangeRate(from, to, date),
    enabled: Boolean(workspaceId && currency && kept === null),
  });
  const converted =
    rate.data && net > 0 ? (net * rate.data).toFixed(amountScaleOf(currency ?? from)) : '';
  const text = typed && typed.currency === currency ? typed.text : (kept ?? converted);

  return {
    currency,
    text,
    setText: next => setTyped({ currency: to, text: next }),
    value: currency ? Number(text) : undefined,
  };
}
