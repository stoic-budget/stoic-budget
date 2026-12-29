'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import type React from 'react';
import { formatDayLabel } from '@/app/components/charts/chart-format';
import { PRIVATE_CLASS, PrivateAmount } from '@/app/components/ui/private-amount';
import { useWorkspacePermission } from '@/app/hooks/useWorkspacePermission';
import { useIntlayer } from '@/app/i18n';
import type { CryptoCoinDetail } from '../hooks/useCoinCard';
import { shortenAddress } from './address';
import { GainCell } from './HoldingsTable';

const figure = { fontVariantNumeric: 'tabular-nums', fontWeight: 500 } as const;

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Box sx={{ display: 'grid', gap: 0.25, minWidth: 0 }}>
      <Typography variant="body2" sx={{ fontSize: 13, color: 'var(--text-muted)' }}>
        {label}
      </Typography>
      <Box sx={{ fontSize: 15, ...figure }}>{children}</Box>
    </Box>
  );
}

/**
 * What the coin is worth and what it gained, the same figures as its holdings row. A coin
 * with no price says why in one sentence instead: no zeros, no empty chart.
 */
export function CoinCardSummary({
  detail,
  locale,
  money,
  formatPrice,
  onChooseCoin,
}: {
  detail: CryptoCoinDetail;
  locale: string;
  money: (value: number) => string;
  formatPrice: (value: number) => string;
  onChooseCoin: () => void;
}): React.JSX.Element {
  const t = useIntlayer('cryptoCoinCard');
  const p = useIntlayer('cryptoPage');
  const picker = useIntlayer('cryptoCoinPicker');
  const canEdit = useWorkspacePermission('wallet.edit');
  const amount = new Intl.NumberFormat(locale, { maximumFractionDigits: 6 }).format(
    Number(detail.amount),
  );
  const holding = detail.holding;

  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <Box
        sx={{
          display: 'grid',
          gap: 2,
          gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
        }}
      >
        <Line label={p.balance.value}>
          {amount} {detail.asset}
        </Line>
        {holding && (
          <>
            <Line label={p.worth.value}>
              <span className={PRIVATE_CLASS}>
                {holding.value === null ? '—' : money(holding.value)}
              </span>
            </Line>
            <Line label={p.price.value}>
              {holding.price === null ? '—' : formatPrice(holding.price)}
              {holding.priceAsOf && (
                <Typography variant="caption" sx={{ display: 'block', color: 'var(--text-muted)' }}>
                  {p.priceFrom.value.replace('{{date}}', formatDayLabel(holding.priceAsOf, locale))}
                </Typography>
              )}
            </Line>
            <Line label={p.avgCost.value}>
              {holding.avgCost === null ? (
                <Box component="span" sx={{ color: 'var(--text-muted)', fontWeight: 400 }}>
                  {p.basisUnknown}
                </Box>
              ) : (
                <PrivateAmount>{formatPrice(holding.avgCost)}</PrivateAmount>
              )}
            </Line>
            <Line label={p.unrealized.value}>
              <GainCell holding={holding} money={money} />
            </Line>
          </>
        )}
      </Box>
      {/* An average from the known purchases, but they cover only part of the balance. */}
      {holding && holding.cost === null && holding.avgCost !== null && (
        <Typography
          variant="body2"
          sx={{ fontSize: 13, color: 'var(--text-muted)' }}
          data-testid="coin-profit-unknown"
        >
          {t.profitUnknown}
        </Typography>
      )}
      {detail.earned && (
        <Earned earned={detail.earned} asset={detail.asset} locale={locale} money={money} />
      )}
      {!holding && (
        <Box sx={{ display: 'grid', gap: 1, justifyItems: 'start' }} data-testid="coin-no-price">
          <Typography variant="body2">{detail.needsCoin ? t.needsCoin : t.noPriceYet}</Typography>
          {detail.needsCoin && canEdit && (
            <Button size="small" variant="outlined" onClick={onChooseCoin}>
              {picker.chooseCoin}
            </Button>
          )}
        </Box>
      )}
      {detail.waiting && <Incomplete waiting={detail.waiting} />}
    </Box>
  );
}

/** Interest and rewards of the chart's year: coins, and money only when every reward has it. */
function Earned({
  earned,
  asset,
  locale,
  money,
}: {
  earned: NonNullable<CryptoCoinDetail['earned']>;
  asset: string;
  locale: string;
  money: (value: number) => string;
}): React.JSX.Element {
  const t = useIntlayer('cryptoCoinCard');
  const amount = new Intl.NumberFormat(locale, { maximumFractionDigits: 8 }).format(
    Number(earned.amount),
  );
  const [before, after = ''] = t.earnedYear.value.split('{{figures}}');
  return (
    <Typography variant="body2" sx={{ fontSize: 14, ...figure }} data-testid="coin-earned">
      {before}
      <span className={PRIVATE_CLASS}>
        {amount} {asset}
        {earned.value !== null && ` · ${money(earned.value)}`}
      </span>
      {earned.value === null && ` · ${t.earnedIncomplete.value}`}
      {after}
    </Typography>
  );
}

/** Rows not stored yet: the card says it is incomplete and why, as the page summary does. */
function Incomplete({
  waiting,
}: {
  waiting: NonNullable<CryptoCoinDetail['waiting']>;
}): React.JSX.Element {
  const t = useIntlayer('cryptoCoinCard');
  const lines = [
    [waiting.coin, t.waitsForCoin.value],
    [waiting.price, t.waitsForPrice.value],
    [waiting.rate, t.waitsForRate.value],
  ] as const;
  return (
    <Box sx={{ fontSize: 14 }} data-testid="coin-incomplete">
      <Box
        component="span"
        aria-hidden
        sx={{
          display: 'inline-block',
          width: 6,
          height: 6,
          borderRadius: '50%',
          bgcolor: 'var(--attention)',
          mr: 0.75,
          verticalAlign: 'middle',
        }}
      />
      {t.incomplete}
      {lines
        .filter(([count]) => count > 0)
        .map(([count, label]) => (
          <Typography key={label} variant="body2" sx={{ fontSize: 13, color: 'var(--text-muted)' }}>
            {label.replace('{{count}}', String(count))}
          </Typography>
        ))}
    </Box>
  );
}

/** Where the coin is: each wallet, exchange account or manual holding, with its amount. */
export function CoinPlaces({
  places,
  asset,
  locale,
}: {
  places: CryptoCoinDetail['places'];
  asset: string;
  locale: string;
}): React.JSX.Element | null {
  const t = useIntlayer('cryptoCoinCard');
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 6 });
  if (places.length === 0) {
    return null;
  }
  return (
    <Box>
      <Typography sx={{ fontSize: 15, fontWeight: 500, mb: 0.5 }}>{t.whereHeld}</Typography>
      {places.map(place => {
        // A manual holding's wallet carries a stored English label: the localized words instead.
        const name =
          place.kind === 'manual'
            ? t.enteredByHand.value
            : place.label || shortenAddress(place.address) || place.chainName;
        const detail = place.kind === 'onchain' ? place.chainName : null;
        return (
          <Box
            key={place.walletId}
            data-testid="coin-place"
            sx={{
              display: 'flex',
              alignItems: 'baseline',
              justifyContent: 'space-between',
              gap: 2,
              py: 0.75,
              borderTop: 1,
              borderColor: 'divider',
              fontSize: 14,
            }}
          >
            <Box sx={{ minWidth: 0 }}>
              <Box sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</Box>
              {detail && (
                <Typography variant="caption" sx={{ color: 'var(--text-muted)' }}>
                  {detail}
                </Typography>
              )}
            </Box>
            <Box className={PRIVATE_CLASS} sx={{ ...figure, whiteSpace: 'nowrap' }}>
              {format.format(Number(place.amount))} {asset}
            </Box>
          </Box>
        );
      })}
    </Box>
  );
}
