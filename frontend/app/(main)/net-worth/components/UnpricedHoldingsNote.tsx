'use client';

import Alert from '@mui/material/Alert';
import type React from 'react';
import { useIntlayer } from '@/app/i18n';
import { useInvestments } from '../hooks/useInvestments';
import { isUnpriced } from './investment-price';

/**
 * Holdings no quote source has priced, by name. They add nothing to the
 * totals, and a figure that leaves them out without a word reads as money
 * that went missing (#696).
 */
export function UnpricedHoldingsNote(): React.JSX.Element | null {
  const t = useIntlayer('netWorthPage');
  const { accounts } = useInvestments();
  const names = accounts.flatMap(account => account.holdings.filter(isUnpriced).map(h => h.name));
  if (names.length === 0) {
    return null;
  }
  return (
    <Alert severity="warning" sx={{ mt: 2 }}>
      {`${t.noPriceLeftOut.value}: ${names.join(', ')}`}
    </Alert>
  );
}
