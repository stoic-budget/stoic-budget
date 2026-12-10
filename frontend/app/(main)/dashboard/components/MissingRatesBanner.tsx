'use client';

import Alert from '@mui/material/Alert';
import Link from 'next/link';
import type React from 'react';
import { useIntlayer } from '@/app/i18n';
import type { MissingRate } from '@/app/lib/contracts';
import { formatStoredDate } from '@/app/lib/user-format-store';

const RATES_HREF = '/settings/profile?tab=data&section=exchange-rates';

/** The manual-rate form, prefilled with `day` when the caller knows which day lacks a rate. */
export const ratesHref = (day?: string): string => (day ? `${RATES_HREF}&day=${day}` : RATES_HREF);

/** The earliest day any of them lacks a rate: a rate set for it reaches every later one. */
export const earliestDay = (missing: readonly MissingRate[]): string | undefined =>
  missing.map(gap => gap.firstDay).sort()[0];

/**
 * The way out of an unknown total: the page where a manual rate is added. With `day` it names the
 * day the rate must cover (the earliest one a row is missing).
 */
export function SetRateLink({ day }: { day?: string }): React.JSX.Element {
  const t = useIntlayer('dashboardHeader');
  return (
    <Link className="seneca-rates-link" href={ratesHref(day)}>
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
  day,
}: {
  template: string;
  currencies: readonly string[];
  day?: string;
}): React.JSX.Element {
  return (
    <Alert severity="warning" sx={{ mt: 1.5 }}>
      {template.replace(/\{\{?currencies\}?\}/, currencies.join(', '))} <SetRateLink day={day} />
    </Alert>
  );
}

/**
 * Rows in a currency without their day's rate, which leaves figures unknown: say which, with the
 * way to fix it. `missing` also gives the link the day to rate.
 */
export function MissingRatesBanner({
  notCounted = [],
  missing = [],
}: {
  notCounted?: readonly string[];
  missing?: readonly MissingRate[];
}): React.JSX.Element | null {
  const t = useIntlayer('dashboardHeader');
  const currencies = [...new Set([...notCounted, ...missing.map(gap => gap.currency)])];
  if (currencies.length === 0) return null;
  return (
    <div className="seneca-dashboard__rates-banner" role="status">
      <div>{t.notCountedRates.value.replace('{{currencies}}', currencies.join(', '))}</div>
      <SetRateLink day={earliestDay(missing)} />
    </div>
  );
}
