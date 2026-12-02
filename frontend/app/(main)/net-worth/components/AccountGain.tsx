'use client';

import Typography from '@mui/material/Typography';
import type React from 'react';
import { PrivateAmount } from '@/app/components/ui/private-amount';
import { useIntlayer } from '@/app/i18n';

/** An account's gain; a dash while a holding has no exchange rate and the gain is unknown (#1218). */
export function AccountGain({
  gain,
  money,
}: {
  gain: number | null;
  money: (value: number) => string;
}): React.JSX.Element {
  const t = useIntlayer('netWorthPage');
  const color = gain === null ? 'text.secondary' : gain >= 0 ? 'success.main' : 'error.main';
  return (
    <Typography variant="body2" sx={{ color }}>
      {t.gain}:{' '}
      {gain === null ? (
        '—'
      ) : (
        <PrivateAmount>
          {gain >= 0 ? '+' : '−'}
          {money(Math.abs(gain))}
        </PrivateAmount>
      )}
    </Typography>
  );
}
