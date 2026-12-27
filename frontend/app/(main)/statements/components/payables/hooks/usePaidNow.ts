'use client';

import { useCallback, useState } from 'react';
import type { PayableDirection } from '@/app/lib/payables-api';
import { type CashState, IN_HAND, today } from '../MarkPaidFields';
import { useAccountAmount } from './useAccountAmount';
import { useCashPaymentOptions } from './useCashPaymentOptions';

const emptyCash = (): CashState => ({ walletId: null, paidOn: today(), categoryId: '' });

/** The account and day of an entry saved as already settled, as the drawer holds them. */
export function usePaidNow({
  currency,
  direction,
  amount,
  enabled,
}: {
  currency: string;
  direction: PayableDirection;
  amount: number;
  enabled: boolean;
}) {
  const [cash, setCash] = useState<CashState>(emptyCash);
  const options = useCashPaymentOptions({ currency, direction, enabled });
  // The first account in the bill's currency until one is picked; none: cash in hand.
  const account =
    cash.walletId === IN_HAND || options.wallets.some(wallet => wallet.id === cash.walletId)
      ? cash.walletId
      : (options.defaultWalletId ?? (options.walletsLoading ? null : IN_HAND));
  const accountAmount = useAccountAmount({
    wallet: options.wallets.find(wallet => wallet.id === account),
    billCurrency: currency,
    net: amount,
    date: cash.paidOn,
  });
  const resetAmount = accountAmount.reset;
  const reset = useCallback(() => {
    setCash(emptyCash());
    resetAmount();
  }, [resetAmount]);
  return { cash, setCash, reset, account, accountAmount, options };
}
