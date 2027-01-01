import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import clsx from 'clsx';
import type React from 'react';
import { PRIVATE_CLASS } from '@/app/components/ui/private-amount';

const GRID_SX = {
  display: 'grid',
  gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(4, minmax(0, 1fr))' },
  columnGap: 3,
  rowGap: 3,
  alignItems: 'start',
} as const;

const TONE = {
  neutral: 'text.primary',
  positive: 'var(--money-up)',
  negative: 'var(--money-down)',
} as const;

/** The headline figures, side by side on the page itself: no cards around them. */
export function Figures({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <Box data-testid="returns-kpis" sx={GRID_SX}>
      {children}
    </Box>
  );
}

export function Figure({
  label,
  value,
  caption,
  tone = 'neutral',
  plain = false,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  caption?: React.ReactNode;
  tone?: keyof typeof TONE;
  /** Not an amount (a percentage, a loading bar): stays readable in privacy mode. */
  plain?: boolean;
}): React.JSX.Element {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography sx={{ fontSize: 14, color: 'var(--text-muted)' }}>{label}</Typography>
      <Typography
        component="div"
        className={clsx(!plain && PRIVATE_CLASS)}
        sx={{
          mt: 0.5,
          fontSize: { xs: 22, sm: 28 },
          fontWeight: 500,
          lineHeight: 1.2,
          fontVariantNumeric: 'tabular-nums',
          overflowWrap: 'anywhere',
          color: TONE[tone],
        }}
      >
        {value}
      </Typography>
      {caption && (
        <Typography component="div" sx={{ mt: 0.5, fontSize: 13, color: 'var(--text-muted)' }}>
          {caption}
        </Typography>
      )}
    </Box>
  );
}

/** A named part of the page: a heading and its content, unframed. */
export function Section({
  title,
  children,
}: {
  title: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <Box component="section">
      <Typography component="h2" sx={{ mb: 1.5, fontSize: 16, fontWeight: 500 }}>
        {title}
      </Typography>
      {children}
    </Box>
  );
}
