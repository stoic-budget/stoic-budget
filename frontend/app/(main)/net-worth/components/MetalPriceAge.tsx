'use client';

import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useIntlayer } from '@/app/i18n';
import type { MetalLot } from '../hooks/useMetals';
import { isStaleQuote } from './investment-price';

/**
 * One warning for the card when an automatic quote has stopped updating, with
 * the date of the oldest such quote. A price typed in by hand never warns: it
 * is not a feed that can stop (#696).
 */
export function MetalPriceAge({ lots, now }: { lots: MetalLot[]; now?: Date }) {
  const t = useIntlayer('netWorthPage');
  const stale = lots.filter(lot => isStaleQuote(lot, now));
  if (stale.length === 0) return null;
  const oldest = stale.map(lot => String(lot.pricedAt).slice(0, 10)).sort()[0];
  return (
    <Typography
      variant="caption"
      sx={{ color: 'text.secondary', display: 'block', mt: 1 }}
      data-testid="metal-price-stale"
    >
      <Box
        component="span"
        aria-hidden
        sx={{
          display: 'inline-block',
          width: 6,
          height: 6,
          borderRadius: '50%',
          bgcolor: 'var(--attention)',
          mr: 0.5,
          verticalAlign: 'middle',
        }}
      />
      {t.priceFrom.value.replace('{{date}}', oldest)} · {t.stalePrice.value}
    </Typography>
  );
}

/** The date the metal's price is from, as the totals row has always shown it. */
export function MetalPriceFrom({ pricedAt }: { pricedAt: string | null }) {
  const t = useIntlayer('netWorthPage');
  if (!pricedAt) return null;
  return (
    <Typography variant="caption" sx={{ color: 'text.secondary' }}>
      {t.priceFrom.value.replace('{{date}}', String(pricedAt).slice(0, 10))}
    </Typography>
  );
}
