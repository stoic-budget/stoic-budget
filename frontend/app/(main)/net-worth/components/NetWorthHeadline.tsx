'use client';

import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import type React from 'react';
import { MissingRatesBanner } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { formatDayLabel } from '@/app/components/charts/chart-format';
import { ArrowDownRight, ArrowUpRight } from '@/app/components/icons';
import { EmptyState } from '@/app/components/ui/EmptyState';
import { fillTemplateNodes, PrivateAmount } from '@/app/components/ui/private-amount';
import { useIntlayer } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import { formatStoredDateWithOptions } from '@/app/lib/user-format-store';
import type { NetWorthData, NetWorthDenominated, NetWorthView } from '../hooks/useNetWorth';
import { nextMilestone } from '../milestone';
import { useNetWorthDisplay } from '../net-worth-display';
import { LeftOutAccountsNote } from './LeftOutAccountsNote';
import { NetWorthChart } from './NetWorthChart';
import { NoRateNote } from './NoRateNote';
import { cardSx, WholeMoney } from './net-worth-ui';
import { UnpricedHoldingsNote } from './UnpricedHoldingsNote';

interface NetWorthHeadlineProps {
  data: NetWorthData;
  /** The same figures in ounces, when the page is measured in metal and a price was found. */
  inMetal: NetWorthDenominated | null;
  denominate: 'XAU' | null;
  view: NetWorthView;
  locale: string;
  /** Under the chart: the window tabs. */
  footer?: React.ReactNode;
  /** Under a hairline at the foot of the card: the figures that make up the total. */
  figures?: React.ReactNode;
}

function daysBetween(from: string, to: string): number {
  return Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000));
}

/** The figure, how it moved over the window, the chart and the window under it. */
export function NetWorthHeadline({
  data,
  inMetal,
  denominate,
  view,
  locale,
  footer,
  figures,
}: NetWorthHeadlineProps): React.JSX.Element {
  const t = useIntlayer('netWorthPage');
  const display = useNetWorthDisplay();
  const currency = data.currency;
  const formatOunces = (value: number) =>
    `${new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value)} ozt`;
  // Whole units: the page is an overview, the cents wait in the tooltips.
  const whole = (value: number) => formatMoney(value, currency, locale, { fractionDigits: 0 });
  const show = (value: number) => (inMetal ? formatOunces(value) : whole(value));
  // The chart's value lines: whole units, short enough for the axis.
  const tick = (value: number) =>
    inMetal ? formatOunces(value) : formatMoney(value, currency, locale, { notation: 'compact' });
  const headline = inMetal ?? data;
  // Null while a currency has no rate: the figures show a dash, the chart a gap.
  const change = headline.change;
  const isPositive = (change ?? 0) >= 0;
  // Money is printed in whole units, so a move below half of one is no move.
  const unchanged = change === null || (inMetal ? change : Math.round(change)) === 0;
  const hasData = data.assetsTotal !== 0 || data.liabilitiesTotal !== 0;
  const unknown = data.current === null || data.series.some(point => point.value === null);
  // The next round number, and when this window's pace would reach it.
  const milestone =
    inMetal || data.current === null || data.change === null
      ? null
      : nextMilestone(data.current, data.change, daysBetween(data.from, data.to));

  return (
    <Box sx={cardSx}>
      {/* The one large figure on the page; everything else stays smaller and quieter. */}
      <Typography
        component="p"
        sx={{
          fontSize: { xs: 36, sm: 44 },
          fontWeight: 400,
          lineHeight: 1.1,
          letterSpacing: '-0.02em',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {inMetal ? (
          <PrivateAmount>
            {headline.current === null ? '—' : formatOunces(headline.current)}
          </PrivateAmount>
        ) : (
          <WholeMoney value={headline.current} currency={currency} locale={locale} />
        )}
      </Typography>

      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mt: 1 }}>
        {/* Only the change itself carries a colour; the words around it stay neutral,
            and so does a change of zero: no arrow, no sign, no colour. */}
        {unchanged ? null : isPositive ? (
          <ArrowUpRight size={18} color="var(--money-up)" />
        ) : (
          <ArrowDownRight size={18} color="var(--money-down)" />
        )}
        <Typography
          variant="body2"
          sx={{
            fontWeight: 500,
            fontVariantNumeric: 'tabular-nums',
            color: unchanged
              ? 'text.secondary'
              : isPositive
                ? 'var(--money-up)'
                : 'var(--money-down)',
          }}
        >
          <PrivateAmount>
            {unchanged ? '' : isPositive ? '+' : '−'}
            {change === null ? '—' : show(Math.abs(change))}
          </PrivateAmount>
          {!unchanged &&
            headline.changePercent != null &&
            ` (${isPositive ? '+' : '−'}${Math.abs(headline.changePercent)}%)`}
        </Typography>
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {t.overPeriod}
        </Typography>
      </Box>
      {denominate && !inMetal && (
        <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.5 }}>
          {t.noMetalPrice}
        </Typography>
      )}
      {display.allTimeHigh && !inMetal && data.allTimeHigh && (
        <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.5 }}>
          {fillTemplateNodes(
            t.allTimeHigh.value.replace(
              '{{date}}',
              formatStoredDateWithOptions(
                `${data.allTimeHigh.date}T00:00:00`,
                { day: 'numeric', month: 'long', year: 'numeric' },
                locale,
              ),
            ),
            { value: whole(data.allTimeHigh.value) },
          )}
        </Typography>
      )}
      {milestone && (
        <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.5 }}>
          {fillTemplateNodes(t.milestoneRemaining.value, {
            target: whole(milestone.target),
            remaining: whole(milestone.remaining),
          })}
          {milestone.reachedOn &&
            ` — ${t.milestonePace.value.replace(
              '{{date}}',
              formatDayLabel(milestone.reachedOn, locale),
            )}`}
        </Typography>
      )}

      <LeftOutAccountsNote count={data.accountsLeftOut} />

      {/* A dash or a gap on the page names its currencies in full. With every figure
          known (a rate carried back) the count is enough and the codes wait in the tooltip. */}
      {unknown && <MissingRatesBanner notCounted={data.missingRates} missing={data.missing} />}
      {!unknown && data.missingRates.length > 0 && (
        <Typography
          variant="body2"
          title={`${t.missingRates.value}: ${data.missingRates.join(', ')}`}
          sx={{ color: 'text.secondary', mt: 0.5, width: 'fit-content', cursor: 'help' }}
        >
          {t.missingRatesCount.value.replace('{{count}}', String(data.missingRates.length))}
        </Typography>
      )}
      <UnpricedHoldingsNote />
      <NoRateNote />

      {hasData ? (
        <Box sx={{ mt: 2 }}>
          <NetWorthChart
            points={inMetal ? inMetal.series : data.series}
            // The line stays calm; the change above already says which way it went.
            positive={view === 'performance' ? null : isPositive}
            view={view}
            zeroBaseline={display.zeroBaseline}
            formatValue={show}
            formatTick={tick}
            labels={{
              assets: t.assets.value,
              liabilities: t.liabilities.value,
              net: t.title.value,
            }}
          />
          {footer && <Box sx={{ mt: 1.5, overflowX: 'auto' }}>{footer}</Box>}
          {figures && (
            <Box sx={{ mt: 3, pt: 3, borderTop: '1px solid', borderColor: 'divider' }}>
              {figures}
            </Box>
          )}
        </Box>
      ) : (
        <>
          <EmptyState illustration="net-worth" description={t.empty} compact />
          {/* The way back to a window that does hold something. */}
          {footer && <Box sx={{ mt: 1.5, overflowX: 'auto' }}>{footer}</Box>}
        </>
      )}
    </Box>
  );
}
