'use client';

import Box from '@mui/material/Box';
import type React from 'react';
import { earliestDay, SetRateLink } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import type { MissingRate } from '@/app/lib/contracts';
import { tokens } from '@/lib/theme-tokens';

// Banner-free notice: a soft strip with an ochre dot, no frame and no icon.
export function WarningNote({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <Box
      role="alert"
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1.25,
        borderRadius: tokens.radius.md,
        bgcolor: 'var(--surface-soft)',
        px: 2,
        py: 1,
        fontSize: 14,
        color: 'var(--text-muted)',
      }}
    >
      <span
        aria-hidden
        style={{
          width: 8,
          height: 8,
          borderRadius: '50%',
          background: 'var(--attention)',
          flexShrink: 0,
        }}
      />
      <span>{children}</span>
    </Box>
  );
}

/** The currencies left out of the balance sheet's totals for want of a rate, and how to set one. */
export function BalanceRatesNote({
  sheet,
  label,
}: {
  sheet: { missingRates: readonly string[]; missing: readonly MissingRate[] } | null | undefined;
  label: string;
}): React.JSX.Element | null {
  if (!sheet || sheet.missingRates.length === 0) return null;
  return (
    <WarningNote>
      {`${label}: ${sheet.missingRates.join(', ')}`}{' '}
      <SetRateLink day={earliestDay(sheet.missing)} gaps={sheet.missing} />
    </WarningNote>
  );
}
