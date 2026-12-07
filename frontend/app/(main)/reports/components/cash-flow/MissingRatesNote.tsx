'use client';

import Typography from '@mui/material/Typography';
import Link from 'next/link';
import type React from 'react';
import { useIntlayer } from '@/app/i18n';

/**
 * Totals stay hidden while a currency has no rate for one of its days: name the currencies and
 * point to where a manual rate is added (the earliest missing day is the one it must cover).
 */
export function MissingRatesNote({
  missing,
  message,
}: {
  missing: ReadonlyArray<{ currency: string; firstDay: string }>;
  /** The sentence, with `{{currencies}}` where the codes go. */
  message: string;
}): React.JSX.Element | null {
  const header = useIntlayer('dashboardHeader');
  if (missing.length === 0) return null;
  return (
    <Typography sx={{ fontSize: 14, color: 'var(--attention)' }} role="status">
      {message.replace('{{currencies}}', missing.map(item => item.currency).join(', '))}{' '}
      <Link href="/settings/profile?tab=data&section=exchange-rates">
        {header.missingRatesAction}
      </Link>
    </Typography>
  );
}
