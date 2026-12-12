'use client';

import Box from '@mui/material/Box';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { PRIVATE_CLASS, PrivateAmount } from '@/app/components/ui/private-amount';
import { useIntlayer } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import type { Metal, MetalTotals } from '../hooks/useMetals';
import { METAL_KEYS } from './AddLotDialog';
import { MetalGain } from './MetalGain';
import { MetalPriceFrom } from './MetalPriceAge';

export function formatOunces(value: number, locale: string): string {
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(value)} ozt`;
}

/** One metal's totals, with the discount that decides what a sale would bring. */
export function MetalTotalsRow({
  totals,
  currency,
  locale,
  saving,
  showSilverVat,
  onDiscount,
}: {
  totals: MetalTotals;
  currency: string;
  locale: string;
  saving: boolean;
  showSilverVat: boolean;
  onDiscount: (metal: Metal, percent: number) => void;
}) {
  const t = useIntlayer('netWorthPage');
  const [discount, setDiscount] = useState(String(totals.dealerDiscount));
  const money = (value: number) => formatMoney(value, currency, locale);

  return (
    <Box sx={{ mt: 2 }} data-testid={`metal-total-${totals.metal}`}>
      <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'center' }}>
        <Typography
          variant="subtitle1"
          sx={{
            fontWeight: 500,
          }}
        >
          {t[METAL_KEYS[totals.metal] as 'metalGold']}
        </Typography>
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
          }}
        >
          {formatOunces(totals.fineOunces, locale)}
        </Typography>
        <Typography variant="body2">
          <strong className={PRIVATE_CLASS}>
            {totals.value === null ? '—' : money(totals.value)}
          </strong>
        </Typography>
        <MetalGain
          gain={totals.gain}
          unpricedLots={totals.unpricedLots}
          // No cost per ounce with unpriced lots: none of them has a price.
          known={
            totals.gain !== null && (totals.costPerOunce !== null || totals.unpricedLots === 0)
          }
          money={money}
        />
        {totals.costPerOunce !== null && (
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
            }}
          >
            {t.costPerOunce}: <PrivateAmount>{money(totals.costPerOunce)}</PrivateAmount>
          </Typography>
        )}
        {totals.realized !== 0 && (
          <Typography
            variant="body2"
            sx={{
              color:
                totals.realized === null
                  ? 'text.secondary'
                  : totals.realized >= 0
                    ? 'success.main'
                    : 'error.main',
            }}
            data-testid={`metal-realized-${totals.metal}`}
          >
            {t.realized}:{' '}
            <PrivateAmount>
              {totals.realized === null
                ? '—'
                : `${totals.realized >= 0 ? '+' : '−'}${money(Math.abs(totals.realized))}`}
            </PrivateAmount>
          </Typography>
        )}
        <TextField
          size="small"
          label={t.dealerDiscount.value}
          value={discount}
          onChange={event => setDiscount(event.target.value)}
          onBlur={() => {
            const percent = Number(discount.replace(/^(\d+),(\d{1,2})$/, '$1.$2'));
            if (Number.isFinite(percent) && percent !== totals.dealerDiscount) {
              onDiscount(totals.metal, Math.min(Math.max(percent, 0), 90));
            }
          }}
          disabled={saving}
          sx={{ width: 150 }}
          slotProps={{
            htmlInput: { inputMode: 'decimal' },
          }}
        />
        <MetalPriceFrom pricedAt={totals.pricedAt} />
      </Box>
      {showSilverVat && totals.metal === 'XAG' && (
        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
          }}
        >
          {t.silverVatNote}
        </Typography>
      )}
    </Box>
  );
}
