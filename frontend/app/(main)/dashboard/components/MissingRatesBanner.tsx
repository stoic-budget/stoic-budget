'use client';

import Link from 'next/link';
import type React from 'react';
import { useIntlayer } from '@/app/i18n';

/**
 * Rows in a currency without a rate were counted at face value, or (`notCounted`) left out for
 * want of their day's rate; say which, with the way to fix it.
 */
export function MissingRatesBanner({
  currencies,
  notCounted = [],
}: {
  currencies: string[];
  notCounted?: readonly string[];
}): React.JSX.Element | null {
  const t = useIntlayer('dashboardHeader');
  if (currencies.length === 0 && notCounted.length === 0) return null;
  return (
    <div className="seneca-dashboard__rates-banner" role="status">
      {notCounted.length > 0 && (
        <div>{t.notCountedRates.value.replace('{{currencies}}', notCounted.join(', '))}</div>
      )}
      {currencies.length > 0 && (
        <div>{t.missingRates.value.replace('{{currencies}}', currencies.join(', '))}</div>
      )}
      <Link href="/settings/profile?tab=data&section=exchange-rates">{t.missingRatesAction}</Link>
    </div>
  );
}
