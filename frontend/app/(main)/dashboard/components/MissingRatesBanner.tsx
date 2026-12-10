'use client';

import Alert from '@mui/material/Alert';
import Link from 'next/link';
import type React from 'react';
import { useIntlayer } from '@/app/i18n';
import { formatStoredDate } from '@/app/lib/user-format-store';

const RATES_HREF = '/settings/profile?tab=data&section=exchange-rates';

/** The manual-rate form, prefilled with `day` when the caller knows which day lacks a rate. */
export const ratesHref = (day?: string): string => (day ? `${RATES_HREF}&day=${day}` : RATES_HREF);

/**
 * The way out of an unknown total: the page where a manual rate is added. With `day` it names the
 * day the rate must cover (the earliest one a row is missing).
 */
export function SetRateLink({ day }: { day?: string }): React.JSX.Element {
  const t = useIntlayer('dashboardHeader');
  return (
    <Link href={ratesHref(day)}>
      {day
        ? t.setRateForDay.value.replace('{{day}}', formatStoredDate(day))
        : t.missingRatesAction.value}
    </Link>
  );
}

/** A warning that names the currencies with no rate (`{currencies}` in the text), with the way to set one. */
export function RatesAlert({
  template,
  currencies,
}: {
  template: string;
  currencies: readonly string[];
}): React.JSX.Element {
  return (
    <Alert severity="warning" sx={{ mt: 1.5 }}>
      {template.replace(/\{\{?currencies\}?\}/, currencies.join(', '))} <SetRateLink />
    </Alert>
  );
}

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
      <SetRateLink />
    </div>
  );
}
