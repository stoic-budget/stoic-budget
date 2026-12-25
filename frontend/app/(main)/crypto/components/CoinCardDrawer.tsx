'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Skeleton from '@mui/material/Skeleton';
import Typography from '@mui/material/Typography';
import type React from 'react';
import { useEffect, useState } from 'react';
import { MissingRatesBanner } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { DrawerShell } from '@/app/components/ui/drawer-shell';
import { useIntlayer, useLocale } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import { openCoinCard, useOpenCoinCard } from '../hooks/coin-card-store';
import { useActivityLabels } from '../hooks/useActivityLabels';
import { useCoinCard } from '../hooks/useCoinCard';
import { CoinCardSummary, CoinPlaces } from './CoinCardSummary';
import { CoinPriceChart } from './CoinPriceChart';
import { CryptoTransactionDrawer } from './CryptoTransactionDrawer';
import { CryptoTransactionsTable } from './CryptoTransactionsTable';
import { formatCoinPrice } from './coin-price';
import { TokenIcon } from './TokenIcon';

/** The coin's icon, CoinGecko's full name and the ticker: the name is how a wrong match shows. */
function CoinTitle({
  asset,
  name,
  coinId,
}: {
  asset: string;
  name: string | null;
  coinId: string | null;
}): React.JSX.Element {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 0 }}>
      <TokenIcon asset={asset} coinId={coinId ?? undefined} size={28} />
      <Box sx={{ minWidth: 0 }}>
        <Box sx={{ fontWeight: 500, lineHeight: 1.3 }}>{name ?? asset}</Box>
        {name && (
          <Typography variant="body2" sx={{ fontSize: 13, color: 'var(--text-muted)' }}>
            {asset}
          </Typography>
        )}
      </Box>
    </Box>
  );
}

/**
 * One coin's card, opened from its holdings row or its ticker in the "no price" notice: value
 * and gain, a year of prices with the purchases and sales on it, where it is held, and its
 * transactions. A transaction opens its own drawer; closing that one comes back here.
 */
export function CoinCardDrawer({
  onChooseCoin,
}: {
  /** Opens the coin picker for the ticker; the card closes first, so the picker is on top. */
  onChooseCoin: (asset: string) => void;
}): React.JSX.Element {
  const open = useOpenCoinCard();
  // The coin stays on the card while it slides away.
  const [shown, setShown] = useState<string | null>(open);
  if (open && open !== shown) {
    setShown(open);
  }
  const { locale } = useLocale();
  const t = useIntlayer('cryptoCoinCard');
  const page = useIntlayer('cryptoPage');
  const labels = useActivityLabels();
  const data = useCoinCard(shown, open !== null);
  const [transfer, setTransfer] = useState<{ id: string | null; open: boolean }>({
    id: null,
    open: false,
  });
  // Leaving the page closes the card: the store outlives it.
  useEffect(() => () => openCoinCard(null), []);

  const detail = data.detail;
  const currency = detail?.currency ?? 'USD';
  const money = (value: number) => formatMoney(value, currency, locale);
  const formatPrice = (value: number) =>
    formatCoinPrice(shown ?? '', value, currency, locale, money);

  return (
    <DrawerShell
      isOpen={open !== null}
      onClose={() => openCoinCard(null)}
      width="lg"
      title={
        shown ? (
          <CoinTitle asset={shown} name={detail?.name ?? null} coinId={detail?.coinId ?? null} />
        ) : undefined
      }
    >
      {data.isPending && !detail && (
        <Box sx={{ display: 'grid', gap: 1.5 }} data-testid="coin-card-loading">
          <Skeleton variant="rounded" height={56} />
          <Skeleton variant="rounded" height={200} />
          <Skeleton variant="rounded" height={80} />
        </Box>
      )}
      {data.failed && !detail && (
        <Box sx={{ display: 'grid', gap: 1, justifyItems: 'start' }}>
          <Typography variant="body2">{t.loadFailed}</Typography>
          <Button size="small" variant="outlined" onClick={data.refetch}>
            {page.retry}
          </Button>
        </Box>
      )}
      {detail && (
        <Box sx={{ display: 'grid', gap: 3 }}>
          {/* A figure or a chart day left out for want of a rate: which one, and where to set it. */}
          {detail.missingRates?.length ? (
            <Box sx={{ '& .seneca-dashboard__rates-banner': { m: 0 } }}>
              <MissingRatesBanner notCounted={detail.missingRates} missing={detail.missing} />
            </Box>
          ) : null}
          <CoinCardSummary
            detail={detail}
            locale={locale}
            money={money}
            formatPrice={formatPrice}
            onChooseCoin={() => {
              openCoinCard(null);
              onChooseCoin(detail.asset);
            }}
          />
          {detail.holding && (
            <CoinPriceChart
              asset={detail.asset}
              history={detail.history}
              trades={detail.trades}
              avgCost={detail.holding.avgCost}
              hasOlderTrades={detail.olderTrades}
              rateMissing={Boolean(detail.missingRates?.length)}
              locale={locale}
              formatPrice={formatPrice}
              formatTick={value => formatMoney(value, currency, locale, { notation: 'compact' })}
            />
          )}
          <CoinPlaces places={detail.places} asset={detail.asset} locale={locale} />
          <Box sx={{ minWidth: 0, '& th:first-of-type, & td:first-of-type': { pl: 0 } }}>
            <Typography sx={{ fontSize: 15, fontWeight: 500, mb: 0.5 }}>
              {labels.transactions.title}
            </Typography>
            {data.transfersPending ? (
              <Skeleton variant="rounded" height={80} />
            ) : data.transfersFailed ? (
              <Box sx={{ display: 'grid', gap: 1, justifyItems: 'start' }}>
                <Typography variant="body2" sx={{ color: 'var(--text-muted)' }}>
                  {t.transactionsFailed}
                </Typography>
                <Button size="small" variant="outlined" onClick={data.refetchTransfers}>
                  {page.retry}
                </Button>
              </Box>
            ) : (
              <>
                <CryptoTransactionsTable
                  embedded
                  transactions={data.transfers}
                  labels={labels.transactions}
                  locale={locale}
                  onOpen={id => setTransfer({ id, open: true })}
                />
                {data.transfersCutAt !== null && (
                  <Typography
                    variant="body2"
                    sx={{ mt: 1, fontSize: 13, color: 'var(--text-muted)' }}
                    data-testid="coin-transfers-cut"
                  >
                    {t.newestShown.value.replace('{{count}}', String(data.transfersCutAt))}
                  </Typography>
                )}
              </>
            )}
          </Box>
        </Box>
      )}
      <CryptoTransactionDrawer
        transactionId={transfer.id}
        open={transfer.open}
        onClose={() => setTransfer(current => ({ ...current, open: false }))}
      />
    </DrawerShell>
  );
}
