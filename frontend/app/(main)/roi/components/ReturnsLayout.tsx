import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import clsx from 'clsx';
import type React from 'react';
import { Figure } from '@/app/components/dashboard/ui/Figure';
import { PRIVATE_CLASS } from '@/app/components/ui/private-amount';

const GRID_SX = {
  display: 'grid',
  // One column on a phone: half of it is too narrow for an amount in millions.
  gridTemplateColumns: {
    xs: 'minmax(0, 1fr)',
    sm: 'repeat(2, minmax(0, 1fr))',
    lg: 'repeat(4, minmax(0, 1fr))',
  },
  columnGap: 3,
  rowGap: 3,
  alignItems: 'start',
} as const;

/** The headline figures, side by side on the page itself: no cards around them. */
export function Figures({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <Box data-testid="returns-kpis" sx={GRID_SX}>
      {children}
    </Box>
  );
}

/**
 * A figure stays ink; whether it is up or down shows as a dot by its label. The
 * number shrinks to its column rather than breaking in two.
 */
export function ReturnFigure({
  label,
  value,
  caption,
  tone = 'neutral',
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  caption?: React.ReactNode;
  tone?: 'neutral' | 'positive' | 'negative';
}): React.JSX.Element {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography sx={{ fontSize: 14, color: 'var(--text-muted)' }}>
        {tone !== 'neutral' && (
          <span
            className={`seneca-dashboard__stat-dot seneca-dashboard__stat-dot--${tone}`}
            aria-hidden="true"
          />
        )}
        {label}
      </Typography>
      <Figure className={clsx('seneca-dashboard__stat-value', PRIVATE_CLASS)}>{value}</Figure>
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
      <Typography component="h2" sx={{ mb: 1.5, fontSize: 15, fontWeight: 500 }}>
        {title}
      </Typography>
      {children}
    </Box>
  );
}
