'use client';

import Typography from '@mui/material/Typography';
import type React from 'react';
import { PRIVATE_CLASS, PrivateAmount } from '@/app/components/ui/private-amount';
import { useIntlayer } from '@/app/i18n';
import type { InvestmentHolding } from '../hooks/useInvestments';
import { isUnpriced } from './investment-price';
import { PriceNote } from './PriceNote';

/**
 * A holding's price and value cells. A ticker the source never priced says
 * so, with no value beside it: a 0 there would read as a position worth
 * nothing rather than one whose worth is not known (#696).
 */
export function HoldingPriceCells({
  holding,
  locale,
  money,
}: {
  holding: InvestmentHolding;
  locale: string;
  money: (value: number) => string;
}): React.JSX.Element {
  const t = useIntlayer('netWorthPage');
  if (isUnpriced(holding)) {
    return (
      <>
        <td>
          <Typography
            component="span"
            variant="caption"
            sx={{ color: 'text.secondary' }}
            data-testid="holding-no-price"
          >
            {t.noPrice}
          </Typography>
        </td>
        <td>—</td>
      </>
    );
  }
  return (
    <>
      <td>
        <PrivateAmount>{holding.price}</PrivateAmount> {holding.priceCurrency}
        <PriceNote holding={holding} locale={locale} />
      </td>
      <td className={PRIVATE_CLASS}>{holding.noRate ? '—' : money(holding.value)}</td>
    </>
  );
}
