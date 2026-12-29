'use client';

import Typography from '@mui/material/Typography';
import type React from 'react';
import { gapNames, SetRateLink } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import type { MissingRate } from '@/app/lib/contracts';

/**
 * A figure left unknown for want of a rate, said beside it: the currencies in words (`{{currencies}}`
 * in `template`), then the way to set the rate from the first day it is missing.
 */
export function RateGapNote({
  template,
  gaps,
}: {
  template: string;
  gaps: readonly MissingRate[];
}): React.JSX.Element | null {
  if (gaps.length === 0) return null;
  return (
    <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.5 }}>
      {template.replace('{{currencies}}', gapNames([], gaps).join(', '))}{' '}
      <SetRateLink gaps={gaps} />
    </Typography>
  );
}
