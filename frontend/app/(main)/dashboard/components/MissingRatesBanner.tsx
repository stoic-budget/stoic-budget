'use client';

import Alert from '@mui/material/Alert';
import Link from 'next/link';
import type React from 'react';
import { useIntlayer } from '@/app/i18n';
import type { MissingRate } from '@/app/lib/contracts';
import { formatStoredDate } from '@/app/lib/user-format-store';

const RATES_HREF = '/settings/profile?tab=data&section=exchange-rates';

/**
 * The manual-rate form, prefilled with `day` when the caller knows which day lacks a rate. Gaps
 * that need another currency than the workspace's name their pair, so the form offers exactly it.
 */
export const ratesHref = (day?: string, gaps: readonly Gap[] = []): string => {
  const pairs = gaps.some(gap => gap.to)
    ? [...new Set(gaps.map(gap => (gap.to ? `${gap.currency}-${gap.to}` : gap.currency)))]
    : [];
  return [
    RATES_HREF,
    day ? `&day=${day}` : '',
    pairs.length > 0 ? `&need=${pairs.join(',')}` : '',
  ].join('');
};

/** A currency lacking a rate; `to` when it has to lead into another than the workspace's. */
type Gap = { currency: string; to?: string; firstDay?: string };

/** How a gap is named: the pair when it does not lead into the workspace currency. */
export const gapName = (gap: Gap): string =>
  gap.to ? `${gap.currency} → ${gap.to}` : gap.currency;

/** The names of the gaps, with the codes known only by themselves, each once. */
export const gapNames = (codes: readonly string[], gaps: readonly Gap[]): string[] => {
  const paired = new Set(gaps.filter(gap => gap.to).map(gap => gap.currency));
  return [...new Set([...codes.filter(code => !paired.has(code)), ...gaps.map(gapName)])];
};

/** The earliest day any of them lacks a rate: a rate set for it reaches every later one. */
export const earliestDay = (missing: readonly Gap[] = []): string | undefined =>
  missing
    .map(gap => gap.firstDay)
    .filter(day => day !== undefined)
    .sort()[0];

/**
 * The way out of an unknown total: the page where a manual rate is added. `gaps` is the response's
 * `missing`: the link names the day the rate must cover, the earliest one a row is missing.
 */
export function SetRateLink({
  day: given,
  gaps,
}: {
  /** Overrides the earliest day of `gaps`, for one currency's own. */
  day?: string;
  gaps: readonly Gap[] | undefined;
}): React.JSX.Element {
  const day = given ?? earliestDay(gaps);
  const t = useIntlayer('dashboardHeader');
  return (
    <Link className="seneca-rates-link" href={ratesHref(day, gaps)}>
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
  gaps,
}: {
  template: string;
  currencies: readonly string[];
  day?: string;
  gaps: readonly Gap[] | undefined;
}): React.JSX.Element {
  return (
    <Alert severity="warning" sx={{ mt: 1.5 }}>
      {template.replace(/\{\{?currencies\}?\}/, gapNames(currencies, gaps ?? []).join(', '))}{' '}
      <SetRateLink day={day} gaps={gaps} />
    </Alert>
  );
}

/**
 * Rows in a currency without their day's rate, which leaves figures unknown: say which, with the
 * way to fix it. `missing` also gives the link the day to rate.
 */
export function MissingRatesBanner({
  notCounted = [],
  missing: given,
}: {
  notCounted?: readonly string[];
  missing: readonly MissingRate[] | undefined;
}): React.JSX.Element | null {
  const t = useIntlayer('dashboardHeader');
  const missing = given ?? [];
  const currencies = gapNames(notCounted, missing);
  if (currencies.length === 0) return null;
  return (
    <div className="seneca-dashboard__rates-banner" role="status">
      <div>{t.notCountedRates.value.replace('{{currencies}}', currencies.join(', '))}</div>
      <SetRateLink gaps={missing} />
    </div>
  );
}
