'use client';

import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { MissingRatesBanner } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { EmptyState } from '@/app/components/ui/EmptyState';
import { Kpi } from '@/app/components/ui/kpi';
import { LoadError } from '@/app/components/ui/load-error';
import { joinSummary, PageTitle } from '@/app/components/ui/page-title';
import { fillTemplateNodes, PrivateAmount } from '@/app/components/ui/private-amount';
import { TextTabs } from '@/app/components/ui/text-tabs';
import { useCurrencyDisplay } from '@/app/contexts/CurrencyDisplayContext';
import { useIntlayer, useLocale } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import { plural } from '@/app/lib/plural';
import { formatStoredDateWithOptions } from '@/app/lib/user-format-store';
import {
  FORECAST_HORIZONS,
  type ForecastEvent,
  type ForecastHorizon,
  useForecast,
} from '../hooks/useForecast';
import { ForecastAddExpense } from './ForecastAddExpense';
import { ForecastCaveats } from './ForecastCaveats';
import { ForecastChart } from './ForecastChart';
import { ForecastEvents } from './ForecastEvents';
import { ForecastIncomeStopped } from './ForecastIncomeStopped';
import { FORECAST_CARD_SX } from './ForecastKpi';
import { ForecastSkeleton } from './ForecastSkeleton';
import { ForecastUpcomingHeader, fill } from './ForecastUpcomingHeader';
import { isKnownForecast } from './forecast-known';
import { runwayHeadline } from './forecast-runway';
import { PaycheckPlanner } from './PaycheckPlanner';

const formatDate = (date: string): string =>
  formatStoredDateWithOptions(date, { day: 'numeric', month: 'short' });

export function ForecastContent() {
  const { workspaceCurrency } = useCurrencyDisplay();
  const t = useIntlayer('forecastPage');
  const { locale } = useLocale();
  const {
    data,
    isPending,
    isFetching,
    error,
    horizon,
    setHorizon,
    scenario,
    toggleExcluded,
    setFactor,
  } = useForecast();
  // Excluded sources vanish from the response; remember them so they can be re-ticked.
  const [seen, setSeen] = useState<Map<string, ForecastEvent>>(new Map());
  if (data) {
    for (const event of data.events) {
      if (!seen.has(event.sourceId)) {
        setSeen(current => new Map(current).set(event.sourceId, event));
      }
    }
  }

  const currency = data?.currency ?? workspaceCurrency;
  // Whole sums without ".00" (−€850, not −€850.00); cents only where there are some.
  const formatAmount = (value: number) =>
    formatMoney(value, currency, locale, Number.isInteger(value) ? { fractionDigits: 0 } : {});
  const formatTick = (value: number) =>
    formatMoney(value, currency, locale, { notation: 'compact' });
  const listed: ForecastEvent[] = data
    ? [
        ...data.events,
        // The previous response stays on screen while the new one loads, so it may still hold them.
        ...scenario.exclude
          .filter(id => !data.events.some(event => event.sourceId === id))
          .map(id => seen.get(id))
          .filter((event): event is ForecastEvent => Boolean(event)),
      ].sort((a, b) => a.date.localeCompare(b.date))
    : [];
  const signedWhole = (value: number) =>
    `${value >= 0 ? '+' : '−'}${formatMoney(Math.abs(value), currency, locale, { fractionDigits: 0 })}`;
  const hasOverdue = listed.some(event => event.isOverdue);
  const isEmpty =
    data !== null &&
    data.events.length === 0 &&
    data.everydayMonthly === 0 &&
    data.openingBalance === 0;

  const runway =
    data?.profile === 'business' && isKnownForecast(data) ? runwayHeadline(data, t, locale) : null;

  // The horizon, then any scenario factor moved off 100%.
  const titleSummary = joinSummary([
    fill(t.closingBalance.value, { days: String(horizon) }),
    ...(['incomeFactor', 'expenseFactor'] as const).map(
      key =>
        scenario[key] !== 1 &&
        fill(t.factorOption.value, {
          name: t[key].value,
          percent: String(Math.round(scenario[key] * 100)),
        }),
    ),
  ]);

  return (
    <Box sx={{ px: { xs: 2, md: 4 }, pt: 'var(--seneca-page-top, 24px)', pb: 3, width: '100%' }}>
      <Box
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 2,
          justifyContent: 'flex-end',
          alignItems: 'center',
          mb: 2,
        }}
      >
        <PageTitle path="/forecast" summary={titleSummary} />
        <TextTabs<`${ForecastHorizon}`>
          value={`${horizon}`}
          onChange={next => setHorizon(Number(next) as ForecastHorizon)}
          options={FORECAST_HORIZONS.map(option => ({
            value: `${option}` as `${ForecastHorizon}`,
            label: option,
          }))}
          ariaLabel={t.title.value}
        />
      </Box>

      <ForecastAddExpense />

      {isPending && (
        <ForecastSkeleton horizon={horizon} scenario={scenario} setFactor={setFactor} />
      )}

      {error && <LoadError spacing={2}>{t.error}</LoadError>}

      {data && isEmpty && <EmptyState illustration="subscriptions" description={t.empty} />}

      {data && !isEmpty && (
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            gap: 3,
            opacity: isFetching ? 0.6 : 1,
            transition: 'opacity 150ms ease',
          }}
        >
          <ForecastCaveats caveats={data.caveats} monthsObserved={data.monthsObserved} />
          {/* A currency with no rate makes the forecast unknown, not a face-value guess: say which (#787). */}
          {data.missingRates?.length ? (
            <Box sx={{ '& .seneca-dashboard__rates-banner': { m: 0 } }}>
              <MissingRatesBanner notCounted={[...data.missingRates]} missing={data.missing} />
            </Box>
          ) : null}
          {isKnownForecast(data) && (
            <>
              <Box
                sx={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                  gap: 2,
                }}
              >
                {runway ? (
                  // The day the money runs out, the months it lasts, or that it grows: then the
                  // year's change is its note.
                  <Kpi
                    label={t.runway.value}
                    value={runway.text}
                    note={
                      runway.status === 'growing'
                        ? fillTemplateNodes(
                            fill(t.changeOverDays.value, { days: String(data.runwayDays) }),
                            { amount: signedWhole(data.runwayChange) },
                          )
                        : undefined
                    }
                    tone={runway.status === 'short' ? 'error' : undefined}
                  />
                ) : (
                  <Kpi
                    label={t.safeToSpend.value}
                    value={<PrivateAmount>{formatAmount(data.safeToSpend.amount)}</PrivateAmount>}
                    note={fill(
                      (data.safeToSpend.nextIncomeDate ? t.safeUntilPayday : t.safeUntil).value,
                      { date: formatDate(data.safeToSpend.untilDate) },
                    )}
                    tone={data.safeToSpend.amount > 0 ? 'success' : 'error'}
                  />
                )}
                {data.taxReserve === null || (data.taxReserve ?? 0) > 0 ? (
                  <Kpi
                    label={t.heldForTax.value}
                    value={
                      <PrivateAmount>
                        {data.taxReserve == null ? '—' : formatAmount(data.taxReserve)}
                      </PrivateAmount>
                    }
                    note={
                      (data.profile === 'business' ? t.heldForTaxBusiness : t.heldForTaxNote).value
                    }
                  />
                ) : null}
                <Kpi
                  label={t.lowestBalance.value}
                  value={<PrivateAmount>{formatAmount(data.lowestBalance)}</PrivateAmount>}
                  note={fill(t.onDate.value, { date: formatDate(data.lowestBalanceDate) })}
                  tone={data.lowestBalance < 0 ? 'error' : undefined}
                />
                {/* No shortfall is the normal case, not news: said once, in neutral. The runway
                already says the day it goes negative, or that it grows. */}
                {runway && runway.status !== 'lasting' ? null : (
                  <Kpi
                    label={t.shortfall.value}
                    value={
                      data.shortfallDate
                        ? fill(t.shortfallOn.value, { date: formatDate(data.shortfallDate) })
                        : t.noShortfall.value
                    }
                    tone={data.shortfallDate ? 'error' : undefined}
                  />
                )}
                <Kpi
                  label={fill(t.closingBalance.value, { days: String(data.horizonDays) })}
                  value={<PrivateAmount>{formatAmount(data.closingBalance)}</PrivateAmount>}
                />
                {data.profile === 'home' && <ForecastIncomeStopped data={data} />}
              </Box>

              <Box sx={FORECAST_CARD_SX}>
                {/* What the curve assumes, above it and in two quiet lines: spending,
                then income and the overdue bills it treats as paid today. */}
                <Box sx={{ mb: 2, display: 'grid', gap: 0.25 }}>
                  <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>
                    {fillTemplateNodes(
                      plural(locale, data.monthsObserved, {
                        one: t.everydayNoteOne.value,
                        two: t.everydayNoteTwo.value,
                        few: t.everydayNoteFew.value,
                        many: t.everydayNoteMany.value,
                      }),
                      { amount: formatAmount(data.everydayMonthly) },
                    )}
                  </Typography>
                  {(data.irregularIncomeMonthly > 0 ||
                    data.unscheduledCommitted > 0 ||
                    hasOverdue) && (
                    <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>
                      {[
                        data.irregularIncomeMonthly > 0 &&
                          fillTemplateNodes(t.irregularIncomeNote.value, {
                            amount: formatAmount(data.irregularIncomeMonthly),
                          }),
                        data.unscheduledCommitted > 0 &&
                          fillTemplateNodes(t.unscheduled.value, {
                            amount: formatAmount(data.unscheduledCommitted),
                          }),
                        hasOverdue && t.overdueAssumed.value,
                      ]
                        .filter(Boolean)
                        .map((part, index) => (
                          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list of notes
                          <span key={index}>
                            {index > 0 && ' · '}
                            {part}
                          </span>
                        ))}
                    </Typography>
                  )}
                </Box>
                <ForecastChart
                  days={data.days}
                  events={data.events}
                  lowest={{ date: data.lowestBalanceDate, value: data.lowestBalance }}
                  formatValue={formatAmount}
                  formatTick={formatTick}
                />
              </Box>
            </>
          )}

          <PaycheckPlanner />

          <Box sx={FORECAST_CARD_SX}>
            <ForecastUpcomingHeader scenario={scenario} setFactor={setFactor} />
            <ForecastEvents
              events={listed}
              excluded={scenario.exclude}
              onToggle={toggleExcluded}
              formatAmount={formatAmount}
            />
          </Box>
        </Box>
      )}
    </Box>
  );
}
