'use client';

import Box from '@mui/material/Box';
import Skeleton from '@mui/material/Skeleton';
import Typography from '@mui/material/Typography';
import Link from 'next/link';
import { MissingRatesBanner } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { isUnpriced } from '@/app/(main)/net-worth/components/investment-price';
import { useInvestments } from '@/app/(main)/net-worth/hooks/useInvestments';
import { useMetals } from '@/app/(main)/net-worth/hooks/useMetals';
import type { NetWorthData } from '@/app/(main)/net-worth/hooks/useNetWorth';
import { Figure } from '@/app/components/dashboard/ui/Figure';
import { ChevronRight } from '@/app/components/icons';
import { PRIVATE_CLASS } from '@/app/components/ui/private-amount';
import { useIntlayer } from '@/app/i18n';
import { formatMoney } from '@/app/lib/format-money';
import { type HoldingPart, sumKnown } from '../holdings-total';
import { useCryptoValue } from '../hooks/useCryptoValue';

/**
 * What everything held is worth and where it is. Nothing held anywhere says
 * nothing, so then there is no block at all.
 */
export function HoldingsTotal({ data, locale }: { data: NetWorthData; locale: string }) {
  const t = useIntlayer('holdingsPage');
  const names = useIntlayer('netWorthPage');
  const property = useIntlayer('netWorthProperty');
  const { nav } = useIntlayer('navigation');
  const investments = useInvestments();
  const metals = useMetals();
  const crypto = useCryptoValue();

  if (investments.isPending || metals.isPending || crypto.isPending) {
    return <Skeleton variant="rounded" height={88} />;
  }

  const parts: HoldingPart[] = [
    { key: 'crypto', value: crypto.value },
    {
      key: 'brokerage',
      value: investments.error ? null : sumKnown(investments.accounts.map(item => item.value)),
    },
    {
      key: 'metals',
      value: metals.summary ? sumKnown(metals.summary.byMetal.map(item => item.value)) : null,
    },
    ...(data.properties.length > 0
      ? [{ key: 'property' as const, value: sumKnown(data.properties.map(item => item.value)) }]
      : []),
  ];
  // Left out of the sum, as on the crypto page and the account card, so they are named.
  const notPriced = [
    ...crypto.unpriced,
    ...investments.accounts
      .flatMap(account => account.holdings)
      .filter(isUnpriced)
      .map(holding => holding.name),
  ];
  if (parts.every(part => part.value === 0) && notPriced.length === 0) return null;

  const total = sumKnown(parts.map(part => part.value));
  // An account with no rate is explained by its own card below, not twice.
  const explainedBelow = parts.some(part => part.key === 'brokerage' && part.value === null);
  const money = (value: number | null) =>
    value === null ? '—' : formatMoney(value, data.currency, locale);
  const labels = {
    crypto: nav.crypto.value,
    brokerage: t.brokerage.value,
    metals: names.metalsTitle.value,
    property: property.title.value,
  };

  return (
    <Box data-testid="holdings-total">
      <Typography sx={{ color: 'var(--text-muted)', fontSize: 13, mb: 0.5 }}>
        {t.totalLabel}
      </Typography>
      <Figure className={PRIVATE_CLASS}>{money(total)}</Figure>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 3, rowGap: 0.5, mt: 1 }}>
        {parts.map(part => {
          const body = (
            <>
              <Box component="span" sx={{ color: 'var(--text-muted)' }}>
                {labels[part.key]}
              </Box>
              <Box component="span" className={PRIVATE_CLASS} sx={{ fontWeight: 500 }}>
                {money(part.value)}
              </Box>
            </>
          );
          const sx = { display: 'inline-flex', alignItems: 'center', gap: 0.75, fontSize: 14 };
          return part.key === 'crypto' ? (
            <Box
              key={part.key}
              component={Link}
              href="/crypto"
              sx={{
                ...sx,
                color: 'inherit',
                textDecoration: 'none',
                '&:hover': { color: 'var(--link)' },
                '&:active': { opacity: 0.7 },
              }}
            >
              {body}
              <ChevronRight size={14} aria-hidden />
            </Box>
          ) : (
            <Box key={part.key} sx={sx} data-testid={`holdings-part-${part.key}`}>
              {body}
            </Box>
          );
        })}
      </Box>
      {notPriced.length > 0 && (
        <Typography sx={{ color: 'var(--text-muted)', fontSize: 13, mt: 1 }}>
          {t.notPriced.value.replace('{{names}}', notPriced.join(', '))}
        </Typography>
      )}
      {total === null && !explainedBelow && <MissingRatesBanner missing={data.missing} />}
    </Box>
  );
}
