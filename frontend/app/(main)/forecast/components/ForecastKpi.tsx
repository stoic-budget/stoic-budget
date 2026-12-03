'use client';

import { tokens } from '@/lib/theme-tokens';

/** A forecast card: the frame every block of the page sits in. */
export const FORECAST_CARD_SX = {
  border: '1px solid',
  borderColor: 'divider',
  borderRadius: tokens.radius.md,
  bgcolor: 'background.paper',
  p: 3,
} as const;
