'use client';

import Alert from '@mui/material/Alert';
import type React from 'react';
import { earliestDay, SetRateLink } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { useIntlayer } from '@/app/i18n';
import { useInvestments } from '../hooks/useInvestments';
import { useMetals } from '../hooks/useMetals';

/**
 * Holdings and metal lots priced in a currency with no exchange rate to
 * the workspace's. They add nothing to the totals, so the totals are partial,
 * and a 0 beside them would read as a position worth nothing (#1218).
 */
export function NoRateNote(): React.JSX.Element | null {
  const t = useIntlayer('netWorthPage');
  const { accounts } = useInvestments();
  const { summary } = useMetals();
  const names = [
    ...accounts.flatMap(account => account.holdings.filter(h => h.noRate).map(h => h.name)),
    ...(summary?.lots ?? []).filter(lot => lot.noRate).map(lot => lot.name),
  ];
  if (names.length === 0) {
    return null;
  }
  const missing = [...accounts.flatMap(account => account.missing), ...(summary?.missing ?? [])];
  return (
    <Alert severity="warning" sx={{ mt: 2 }}>
      {`${t.missingRates.value}: ${names.join(', ')}`}{' '}
      <SetRateLink day={earliestDay(missing)} gaps={missing} />
    </Alert>
  );
}
