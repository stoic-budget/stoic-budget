'use client';

import Typography from '@mui/material/Typography';
import type React from 'react';
import { gapName, SetRateLink } from '@/app/(main)/dashboard/components/MissingRatesBanner';

/**
 * Totals stay hidden while a currency has no rate for one of its days: name the currencies and
 * point to where a manual rate is added (the earliest missing day is the one it must cover).
 */
export function MissingRatesNote({
  missing,
  message,
}: {
  missing: ReadonlyArray<{ currency: string; firstDay: string; to?: string }>;
  /** The sentence, with `{{currencies}}` where the codes go. */
  message: string;
}): React.JSX.Element | null {
  if (missing.length === 0) return null;
  return (
    <Typography sx={{ fontSize: 14, color: 'var(--attention)' }} role="status">
      {message.replace('{{currencies}}', missing.map(gapName).join(', '))}{' '}
      <SetRateLink day={missing.map(item => item.firstDay).sort()[0]} gaps={missing} />
    </Typography>
  );
}
