'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Skeleton from '@mui/material/Skeleton';
import Typography from '@mui/material/Typography';
import Link from 'next/link';
import { LazyReturnsArea } from '@/app/components/charts/lazy-charts';
import { EmptyState } from '@/app/components/ui/EmptyState';
import { NoticeLine } from '@/app/components/ui/notice-line';
import { TextTabs } from '@/app/components/ui/text-tabs';
import { useIntlayer, useLocale } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import { RETURNS_RANGES, type ReturnsRange } from '../helpers/roi-url-state';
import { type ReturnsData, type ReturnsSource, useReturns } from '../hooks/useReturns';
import { useUnmeasuredText, useValueCaption } from '../hooks/useValueCaption';
import {
  formatSignedPercent,
  hasNothingToShow,
  nothingCounted,
  onlyCrypto,
  rangeLabel,
} from '../returns-display';
import { ReturnsFlags } from './ReturnsFlags';
import { Figures, ReturnFigure, Section } from './ReturnsLayout';
import { SourcesTable } from './SourcesTable';

/** An annual rate is only stated for a window that is at least a year long. */
const YEAR_DAYS = 365;

interface PerformanceTabProps {
  range: ReturnsRange;
  onRangeChange: (range: ReturnsRange) => void;
}

/** What the investments made over a window, against what was put into them. */
export function PerformanceTab({ range, onRangeChange }: PerformanceTabProps) {
  const t = useIntlayer('roiPage');
  const { data, isPending, isError } = useReturns(range);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {!(data && onlyCrypto(data)) && (
        <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
          <TextTabs<ReturnsRange>
            value={range}
            onChange={onRangeChange}
            options={RETURNS_RANGES.map(option => ({
              value: option,
              label: rangeLabel(option, t.rangeAll.value),
            }))}
            ariaLabel={t.rangeLabel.value}
          />
        </Box>
      )}

      {isError && <NoticeLine tone="error">{t.loadError}</NoticeLine>}
      {isPending && <PerformanceSkeleton />}
      {data && <PerformanceBody data={data} />}
    </Box>
  );
}

/** The tab while the returns load: the cards and headers in place, the figures as bars. */
function PerformanceSkeleton() {
  const t = useIntlayer('roiPage');
  const bar = <Skeleton variant="text" width={120} />;
  const caption = <Skeleton variant="text" width={140} />;
  return (
    <>
      <Figures>
        <ReturnFigure label={t.netInvested.value} value={bar} caption={caption} />
        <ReturnFigure label={t.valueNow.value} value={bar} />
        <ReturnFigure label={t.gainPeriod.value} value={bar} />
        <ReturnFigure label={t.returnLabel.value} value={bar} caption={caption} />
      </Figures>
      <Section title={t.chartTitle}>
        <div className="seneca-chart__box">
          <Skeleton variant="rounded" height="100%" />
        </div>
      </Section>
      <Section title={t.sourcesTitle}>
        <SourcesTable sources={null} formatMoney={String} sourceName={() => ''} />
      </Section>
    </>
  );
}

function PerformanceBody({ data }: { data: ReturnsData }) {
  const t = useIntlayer('roiPage');
  const { locale } = useLocale();
  // Null: a rate is missing or nothing is in the return; the notes below say which.
  const money = (value: number | null): string =>
    value === null ? '—' : formatMoney(value, data.currency, locale);
  const sourceName = (source: ReturnsSource): string =>
    source.kind === 'metals'
      ? t.metalsName.value
      : source.kind === 'crypto'
        ? t.cryptoName.value
        : source.name;
  const valueCaption = useValueCaption(data, money, sourceName);
  // Read from the answer: no figures for want of a rate, or with no account in the return.
  const unmeasured = useUnmeasuredText(data);

  const openHoldings = (
    <Button component={Link} href="/holdings" variant="outlined" size="small">
      {t.openHoldings}
    </Button>
  );

  if (hasNothingToShow(data)) {
    return <EmptyState illustration="net-worth" description={t.empty} action={openHoldings} />;
  }

  // What the figures stand on reads as footnotes, under the accounts it is about.
  const breakdown = (
    <>
      <Section title={t.sourcesTitle}>
        <SourcesTable sources={data.sources} formatMoney={money} sourceName={sourceName} />
      </Section>

      <ReturnsFlags
        flags={data.flags}
        missing={data.missing}
        sources={data.sources}
        sourceName={sourceName}
      />
    </>
  );

  if (nothingCounted(data)) {
    return (
      <>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 2 }}>
          <Typography sx={{ maxWidth: 640, color: 'var(--text-muted)' }}>
            {t.nothingCounted}
          </Typography>
          {openHoldings}
        </Box>
        {breakdown}
      </>
    );
  }

  const { summary } = data;
  const positive = (summary.gain ?? 0) >= 0;
  // A zero, like a missing figure, is neither up nor down.
  const tone = (value: number | null) => (!value ? 'neutral' : positive ? 'positive' : 'negative');
  const annual =
    data.days >= YEAR_DAYS && summary.annualizedPercent !== null
      ? t.annualizedCaption.value.replace(
          '{{rate}}',
          formatSignedPercent(summary.annualizedPercent, locale),
        )
      : null;

  return (
    <>
      <Figures>
        <ReturnFigure
          label={t.netInvested.value}
          value={money(summary.netInvested)}
          // All time, unlike the period columns below: what is in the account now.
          caption={`${t.netInvestedCaption.value} · ${t.allTime.value}`}
        />
        <ReturnFigure
          label={t.valueNow.value}
          value={money(summary.endValue)}
          caption={valueCaption}
        />
        <ReturnFigure
          label={t.gainPeriod.value}
          value={money(summary.gain)}
          tone={tone(summary.gain)}
          caption={
            summary.income !== null && summary.income > 0
              ? t.gainIncomeCaption.value.replace('{{income}}', money(summary.income))
              : undefined
          }
        />
        <ReturnFigure
          label={t.returnLabel.value}
          value={formatSignedPercent(summary.returnPercent, locale)}
          tone={tone(summary.returnPercent)}
          caption={annual ? `${t.methodCaption.value} · ${annual}` : t.methodCaption}
        />
      </Figures>

      <Section title={t.chartTitle}>
        <div className="seneca-chart__box" data-testid="returns-chart">
          {unmeasured === null ? (
            <LazyReturnsArea
              points={data.series}
              positive={positive}
              locale={locale}
              formatValue={money}
              labels={{
                value: t.chartValue.value,
                netContributed: t.netInvested.value,
                gain: t.colGain.value,
              }}
            />
          ) : (
            // No curve to draw: why is said rather than an empty grid.
            <Box
              sx={{
                height: '100%',
                display: 'grid',
                placeItems: 'center',
                color: 'text.secondary',
                typography: 'body2',
              }}
            >
              {unmeasured}
            </Box>
          )}
        </div>
      </Section>

      {breakdown}
    </>
  );
}
