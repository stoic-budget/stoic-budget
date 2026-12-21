'use client';

import { useQuery } from '@tanstack/react-query';
import type React from 'react';
import { earliestDay, ratesHref } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { ForecastChart } from '@/app/(main)/forecast/components/ForecastChart';
import { isKnownForecast } from '@/app/(main)/forecast/components/forecast-known';
import { runwayHeadline } from '@/app/(main)/forecast/components/forecast-runway';
import { PrivateAmount } from '@/app/components/ui/private-amount';
import { useWorkspaceId } from '@/app/hooks/useWorkspaceId';
import { useIntlayer, useLocale } from '@/app/i18n';
import type { ForecastResponse } from '@/app/lib/contracts';
import { apiQueryDecoded } from '@/app/lib/query-fn-schema';
import { queryKeys } from '@/app/lib/query-keys';
import { formatStoredDateWithOptions } from '@/app/lib/user-format-store';
import { useTodayNote } from './overview-month';
import { KpiCard } from './ui';

/** The forecast page opens on 90 days with no scenario; asking the same shares its cache. */
const FORECAST_PARAMS = { days: 90 };

const fill = (template: string, values: Record<string, string>): string =>
  Object.entries(values).reduce(
    (text, [key, value]) => text.replaceAll(`{{${key}}}`, value),
    template,
  );

const formatDate = (date: string): string =>
  formatStoredDateWithOptions(date, { day: 'numeric', month: 'short' });

const RUNWAY_TONE = { short: 'negative', lasting: 'neutral', growing: 'positive' } as const;

/** Nothing to project from: no bills, no subscriptions, no history, no balance. */
function isEmptyForecast(data: ForecastResponse): boolean {
  return data.events.length === 0 && data.everydayMonthly === 0 && data.openingBalance === 0;
}

interface SafeToSpendTileProps {
  formatAmount: (value: number) => string;
}

/**
 * What can be spent until the next payday without missing a bill, or for a
 * business how many months the money lasts. The figure the forecast page
 * leads with, a tile here so it is seen without going there.
 */
export function SafeToSpendTile({ formatAmount }: SafeToSpendTileProps): React.JSX.Element | null {
  const t = useIntlayer('forecastPage');
  const header = useIntlayer('dashboardHeader');
  const { locale } = useLocale();
  const workspaceId = useWorkspaceId();
  // Always the present, whichever month the Overview shows.
  const today = useTodayNote();
  const named = (label: string) => (today ? `${label} · ${today}` : label);
  const { data } = useQuery({
    queryKey: queryKeys.forecast({
      workspaceId,
      days: FORECAST_PARAMS.days,
      scenario: JSON.stringify(FORECAST_PARAMS),
    }),
    queryFn: ({ signal }) =>
      apiQueryDecoded({
        url: '/forecast',
        params: FORECAST_PARAMS,
        signal,
        contract: 'ForecastResponse',
      }),
    enabled: Boolean(workspaceId),
  });

  // A failed or empty forecast leaves the tile out rather than showing a made-up zero.
  if (!data || isEmptyForecast(data)) {
    return null;
  }
  // A currency without a rate makes the projection unknown: a dash, and the currencies named.
  if (!isKnownForecast(data)) {
    return (
      <KpiCard
        label={named(t.safeToSpend.value)}
        value="—"
        plainValue
        tone="neutral"
        caption={header.notCountedRates.value.replace(
          '{{currencies}}',
          (data.missingRates ?? []).join(', '),
        )}
        // The whole tile is the link: with a rate missing it leads to where one is set.
        href={ratesHref(earliestDay(data.missing), data.missing)}
      />
    );
  }

  // The projected balance day by day. Every day counts: a bill is a one-day dip
  // that thinning the line would drop. With room, the forecast page's own chart.
  const spark = { points: data.days.map(day => day.balance) };
  const wideChart =
    data.days.length > 1 ? (
      <ForecastChart days={data.days} formatValue={formatAmount} />
    ) : undefined;
  const runway = data.profile === 'business' ? runwayHeadline(data, t, locale, formatDate) : null;
  const details = [
    {
      label: t.lowestBalance.value,
      value: (
        <>
          <PrivateAmount>{formatAmount(data.lowestBalance)}</PrivateAmount> ·{' '}
          {formatDate(data.lowestBalanceDate)}
        </>
      ),
      plain: true,
    },
    // A business reads the day it goes negative in the headline.
    ...(runway && data.shortfallDate
      ? []
      : [
          {
            label: t.shortfall.value,
            value: data.shortfallDate
              ? fill(t.shortfallOn.value, { date: formatDate(data.shortfallDate) })
              : t.noShortfall.value,
            plain: true,
          },
        ]),
    ...(data.taxReserve && data.taxReserve > 0
      ? [{ label: t.heldForTax.value, value: formatAmount(data.taxReserve) }]
      : []),
  ];

  if (runway) {
    return (
      <KpiCard
        label={named(t.runway.value)}
        // A date or a number of months, not an amount: it stays readable in privacy mode.
        plainValue
        value={runway.text}
        tone={RUNWAY_TONE[runway.status]}
        href="/forecast"
        spark={spark}
        wideChart={wideChart}
        details={details}
      />
    );
  }

  const { amount, untilDate, nextIncomeDate } = data.safeToSpend;
  return (
    <KpiCard
      label={named(t.safeToSpend.value)}
      value={formatAmount(amount)}
      tone={amount > 0 ? 'positive' : 'negative'}
      caption={fill((nextIncomeDate ? t.safeUntilPayday : t.safeUntil).value, {
        date: formatDate(untilDate),
      })}
      href="/forecast"
      spark={spark}
      wideChart={wideChart}
      details={details}
    />
  );
}
