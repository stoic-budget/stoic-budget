'use client';

import AccountBalanceOutlined from '@mui/icons-material/AccountBalanceOutlined';
import Skeleton from '@mui/material/Skeleton';
import type React from 'react';
import { ASSET_CLASS_KEYS } from '@/app/(main)/net-worth/components/InvestmentsCard';
import { NetWorthChart } from '@/app/(main)/net-worth/components/NetWorthChart';
import { type NetWorthRange, useNetWorthPreset } from '@/app/(main)/net-worth/hooks/useNetWorth';
import { formatSignedAmount } from '@/app/components/charts/chart-format';
import { fillTemplateNodes, PrivateAmount } from '@/app/components/ui/private-amount';
import { TextTabs } from '@/app/components/ui/text-tabs';
import { useIntlayer, useLocale } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import { formatStoredDateWithOptions } from '@/app/lib/user-format-store';
import { useIsWideSection } from './section-span';
import { CardEmpty, CardLink, DashboardCard, Figure } from './ui';
import { usePresentPeriod } from './use-period-label';

/**
 * The periods the tabs offer, shortest first. A fixed span is labelled short
 * (`1 mo`, `1 yr`) by Intl in the user's language; the other two have words.
 */
const PERIODS: Array<{ range: NetWorthRange; span?: [number, 'month' | 'year'] }> = [
  { range: '30d', span: [1, 'month'] },
  { range: '90d', span: [3, 'month'] },
  { range: '180d', span: [6, 'month'] },
  { range: 'ytd' },
  { range: '1y', span: [1, 'year'] },
  { range: 'all' },
];

interface NetWorthCardProps {
  /** The dashboard's month, `YYYY-MM`: a past one ends the period on its last day. */
  month: string;
  monthLabel: string;
}

/**
 * Net worth over a period the user picks, as the net worth page draws it,
 * ending today, or on the last day of the month the overview shows.
 */
/** The net worth page on the card's window: the same preset, ending where the card's does. */
export function netWorthHref(range: NetWorthRange, asOf: string | null): string {
  return asOf ? `/net-worth?range=${range}&to=${asOf}` : '/net-worth';
}

export function NetWorthCard({ month, monthLabel }: NetWorthCardProps): React.JSX.Element | null {
  const t = useIntlayer('overviewTab');
  const netWorthText = useIntlayer('netWorthPage');
  const { locale } = useLocale();
  // The last day of the shown month by the workspace's month rule; null for the present one.
  const asOf = usePresentPeriod().measuredOn(month);
  const { data, isFetching, range, setRange } = useNetWorthPreset('30d', asOf);
  const wide = useIsWideSection();

  const options = PERIODS.map(({ range: value, span }) => ({
    value,
    label: span
      ? new Intl.NumberFormat(locale, {
          style: 'unit',
          unit: span[1],
          unitDisplay: 'short',
        }).format(span[0])
      : value === 'ytd'
        ? t.netWorthYearToDate.value
        : netWorthText.rangeAll.value,
  }));
  const action = (
    <>
      <TextTabs<NetWorthRange>
        value={range}
        options={options}
        onChange={setRange}
        ariaLabel={t.netWorthPeriod.value}
      />
      <CardLink href={netWorthHref(range, asOf)}>{t.viewAll}</CardLink>
    </>
  );

  // Until the first answer is in there is no figure to draw, only its place;
  // a failed request says nothing. A period switch keeps the previous figures.
  if (!data) {
    return isFetching ? (
      <DashboardCard
        title={netWorthText.title}
        subtitle={asOf ? monthLabel : undefined}
        action={action}
      >
        <Figure className="seneca-chart__total">
          <Skeleton variant="text" width={180} />
        </Figure>
        <div className="seneca-chart__breakdown">
          <Skeleton variant="text" width={220} />
        </div>
        <div className="seneca-chart__box">
          <Skeleton variant="rounded" height="100%" />
        </div>
      </DashboardCard>
    ) : null;
  }

  const money = (value: number): string => formatMoney(value, data.currency, locale);
  // On the overview a large sum reads in whole units; the cents wait in the tooltip.
  // Null while a currency has no rate: a dash, never a partial sum.
  const whole = (value: number | null): React.ReactNode =>
    value === null ? (
      '—'
    ) : (
      <PrivateAmount title={money(value)}>
        {formatMoney(value, data.currency, locale, { fractionDigits: 0 })}
      </PrivateAmount>
    );
  const shortDate = (date: string): string =>
    formatStoredDateWithOptions(date, { day: 'numeric', month: 'short' });
  const tick = (value: number): string =>
    formatMoney(value, data.currency, locale, { notation: 'compact' });
  const start = data.series[0]?.date;
  const isPositive = (data.change ?? 0) >= 0;
  const hasData = data.assetsTotal !== 0 || data.liabilitiesTotal !== 0;

  return (
    <DashboardCard
      title={netWorthText.title}
      subtitle={asOf ? monthLabel : undefined}
      action={action}
    >
      <div style={{ opacity: isFetching ? 0.6 : 1, transition: 'opacity 150ms ease' }}>
        <Figure className="seneca-chart__total">{whole(data.current)}</Figure>
        <div className="seneca-chart__breakdown">
          <span
            className={
              isPositive ? 'seneca-chart__breakdown-income' : 'seneca-chart__breakdown-expense'
            }
          >
            {data.change === null ? (
              '—'
            ) : (
              <PrivateAmount>{formatSignedAmount(data.change, money)}</PrivateAmount>
            )}
            {data.changePercent != null &&
              ` (${isPositive ? '+' : '−'}${Math.abs(data.changePercent)}%)`}
          </span>{' '}
          {/* Against a named day, not "the period". */}
          {start
            ? String(t.netWorthVsDate.value).replace('{{date}}', shortDate(start))
            : netWorthText.overPeriod}
        </div>
        {/* No rate: the line, the high and the classes were added up without those accounts. */}
        {data.current === null ? null : hasData && wide ? (
          // With the row to itself: what the total is made of, beside the line.
          <div className="seneca-dashboard__chart-aside">
            <div className="seneca-dashboard__chart-aside-main">
              <NetWorthChart
                points={data.series}
                positive={isPositive}
                formatValue={money}
                formatTick={tick}
              />
            </div>
            <div className="seneca-dashboard__chart-aside-side">
              <dl className="seneca-dashboard__stat-details">
                <div>
                  <dt>{netWorthText.assets}</dt>
                  <dd>{whole(data.assetsTotal)}</dd>
                </div>
                <div>
                  <dt>{netWorthText.liabilities}</dt>
                  <dd>{whole(data.liabilitiesTotal)}</dd>
                </div>
              </dl>
              {/* At the peak the high is today's figure again: said in words. */}
              {data.allTimeHigh && (
                <p className="seneca-dashboard__card-sub">
                  {Math.round(data.allTimeHigh.value) === Math.round(data.current)
                    ? t.netWorthAtHigh
                    : fillTemplateNodes(
                        String(netWorthText.allTimeHigh.value).replace(
                          '{{date}}',
                          shortDate(data.allTimeHigh.date),
                        ),
                        {
                          value: formatMoney(data.allTimeHigh.value, data.currency, locale, {
                            fractionDigits: 0,
                          }),
                        },
                      )}
                </p>
              )}
              {data.byAssetClass.length > 0 && (
                <>
                  <div className="seneca-dashboard__card-sub">{netWorthText.assetClasses}</div>
                  <dl className="seneca-dashboard__stat-details">
                    {data.byAssetClass.map(item => {
                      const key =
                        ASSET_CLASS_KEYS[(item.key ?? 'other') as keyof typeof ASSET_CLASS_KEYS] ??
                        ASSET_CLASS_KEYS.other;
                      return (
                        <div key={item.key ?? 'other'}>
                          <dt>{netWorthText[key as 'classOther'].value}</dt>
                          <dd>
                            {whole(item.amount)} ·{' '}
                            <PrivateAmount>{Math.round(item.percent)}%</PrivateAmount>
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                </>
              )}
            </div>
          </div>
        ) : hasData ? (
          <NetWorthChart
            points={data.series}
            positive={isPositive}
            formatValue={money}
            formatTick={tick}
          />
        ) : (
          <CardEmpty icon={AccountBalanceOutlined}>{netWorthText.empty}</CardEmpty>
        )}
      </div>
    </DashboardCard>
  );
}
