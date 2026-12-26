'use client';

import { useQuery } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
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
  /** The person typed the amount shown. */
  edited: boolean;
  /** Drops what was typed: the form starts over. */
  reset: () => void;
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
  scope = '',
}: {
  wallet: { currency: string } | undefined;
  billCurrency: string;
  net: number;
  date: string;
  /** What is booked already: shown as it is, for an account in that currency. */
  booked?: { currency: string; amount: string };
  /** A typed amount is for one entry and one payment: it is dropped when this or `net` changes. */
  scope?: string;
}): AccountAmount {
  const workspaceId = useWorkspaceId();
  const from = billCurrency.toUpperCase();
  const to = wallet?.currency.toUpperCase() ?? from;
  const currency = to === from ? null : to;
  const key = `${to}:${net}:${scope}`;
  const [typed, setTyped] = useState<{ key: string; text: string } | null>(null);
  const reset = useCallback(() => setTyped(null), []);
  const kept = booked && booked.currency === currency ? booked.amount : null;

  const rate = useQuery({
    queryKey: queryKeys.exchangeRate({ workspaceId, from, to, date }),
    queryFn: () => fetchExchangeRate(from, to, date),
    enabled: Boolean(workspaceId && currency && kept === null),
  });
  const converted =
    rate.data && net > 0 ? (net * rate.data).toFixed(amountScaleOf(currency ?? from)) : '';
  const text = typed?.key === key ? typed.text : (kept ?? converted);

  return {
    currency,
    text,
    setText: next => setTyped({ key, text: next }),
    value: currency ? Number(text) : undefined,
    edited: typed?.key === key,
    reset,
  };
}
