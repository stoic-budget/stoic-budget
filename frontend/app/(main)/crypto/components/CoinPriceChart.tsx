'use client';

import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import type React from 'react';
import { LazyNetWorthArea } from '@/app/components/charts/lazy-charts';
import { useIntlayer } from '@/app/i18n';
import type { CryptoCoinDetail } from '../hooks/useCoinCard';

const BUY_COLOR = 'var(--money-up)';
const SELL_COLOR = 'var(--money-down)';

type Trade = CryptoCoinDetail['trades'][number];

/** One mark per day and kind: a buy and a sale on one day are two marks, two buys one. */
export function tradeMarks(trades: readonly Trade[]): Trade[] {
  const byDay = new Map<string, Trade>();
  for (const trade of trades) {
    const key = `${trade.date}:${trade.direction}`;
    const seen = byDay.get(key);
    byDay.set(key, seen ? { ...seen, amount: seen.amount + trade.amount } : { ...trade });
  }
  return [...byDay.values()];
}

/** A filled dot for a purchase, a ring for a sale: told apart by shape, not by colour alone. */
function Mark({ hollow }: { hollow: boolean }): React.JSX.Element {
  const color = hollow ? SELL_COLOR : BUY_COLOR;
  return (
    <Box
      component="span"
      aria-hidden
      sx={{
        display: 'inline-block',
        width: 8,
        height: 8,
        borderRadius: '50%',
        border: `1.5px solid ${color}`,
        bgcolor: hollow ? 'transparent' : color,
        mr: 0.75,
        verticalAlign: 'middle',
      }}
    />
  );
}

/**
 * The coin's price over the year, with its purchases and sales on the line and the average
 * price as a dashed level. A day without a price or a rate is a gap. When CoinGecko gave no
 * history, one plain sentence instead of an empty frame; when only rates are missing, nothing:
 * the card's rate notice above says which one.
 */
export function CoinPriceChart({
  asset,
  history,
  trades,
  avgCost,
  hasOlderTrades,
  rateMissing,
  locale,
  formatPrice,
  formatTick,
}: {
  asset: string;
  history: CryptoCoinDetail['history'];
  trades: readonly Trade[];
  /** Null without purchases on record: no level is drawn. */
  avgCost: number | null;
  /** Some of the coin's transfers are older than the chart's year. */
  hasOlderTrades: boolean;
  /** The card already says a rate is missing. */
  rateMissing: boolean;
  locale: string;
  formatPrice: (value: number) => string;
  /** Short enough for the axis: the full price is in the tooltip. */
  formatTick: (value: number) => string;
}): React.JSX.Element | null {
  const t = useIntlayer('cryptoCoinCard');
  const priced = history.points.filter(point => point.price !== null);
  // A year already stored is drawn even when its last days could not be fetched now.
  if (priced.length < 2 && history.status === 'ready' && rateMissing) {
    return null;
  }
  const title = <Typography sx={{ fontSize: 15, fontWeight: 500 }}>{t.priceYear}</Typography>;
  if (priced.length < 2) {
    return (
      <Box sx={{ display: 'grid', gap: 1, minWidth: 0 }}>
        {title}
        <Typography
          variant="body2"
          sx={{ color: 'var(--text-muted)' }}
          data-testid="coin-no-history"
        >
          {t.historyUnavailable}
        </Typography>
      </Box>
    );
  }
  // A mark sits on the line: a trade on a day without a price is only in the list.
  const pricedDays = new Set(priced.map(point => point.date));
  const marks = tradeMarks(trades).filter(mark => pricedDays.has(mark.date));
  const amountFormat = new Intl.NumberFormat(locale, { maximumFractionDigits: 6 });
  const describeDay = (date: string) =>
    marks
      .filter(mark => mark.date === date)
      .map(mark => ({
        value: t.tradeAmount.value
          .replace('{{kind}}', mark.direction === 'in' ? t.bought.value : t.sold.value)
          .replace('{{amount}}', `${amountFormat.format(mark.amount)} ${asset}`),
      }));

  return (
    <Box sx={{ display: 'grid', gap: 1, minWidth: 0 }}>
      {title}
      <Box sx={{ height: 200 }} data-testid="coin-price-chart">
        <LazyNetWorthArea
          points={history.points.map(point => ({ date: point.date, value: point.price }))}
          positive={null}
          locale={locale}
          formatValue={formatPrice}
          formatTick={formatTick}
          markers={marks.map(mark => ({
            date: mark.date,
            color: mark.direction === 'in' ? BUY_COLOR : SELL_COLOR,
            hollow: mark.direction === 'out',
          }))}
          floor={avgCost ?? undefined}
          describeDay={describeDay}
        />
      </Box>
      <Box
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          columnGap: 2,
          rowGap: 0.5,
          fontSize: 13,
          color: 'var(--text-muted)',
        }}
      >
        {marks.some(mark => mark.direction === 'in') && (
          <span>
            <Mark hollow={false} />
            {t.bought}
          </span>
        )}
        {marks.some(mark => mark.direction === 'out') && (
          <span>
            <Mark hollow />
            {t.sold}
          </span>
        )}
        {avgCost !== null && (
          <span data-testid="coin-average-line">
            {t.averageLine.value.replace('{{price}}', formatPrice(avgCost))}
          </span>
        )}
      </Box>
      {/* 'unavailable' is only ever CoinGecko not answering for a missing day. A missing rate is
          a separate cause the card's rate notice names: both show when both apply. */}
      {history.status === 'unavailable' && (
        <Typography
          variant="body2"
          sx={{ fontSize: 13, color: 'var(--text-muted)' }}
          data-testid="coin-days-missing"
        >
          {t.daysMissing}
        </Typography>
      )}
      {hasOlderTrades && (
        <Typography variant="body2" sx={{ fontSize: 13, color: 'var(--text-muted)' }}>
          {t.olderOffChart}
        </Typography>
      )}
    </Box>
  );
}
