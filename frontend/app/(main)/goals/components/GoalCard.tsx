'use client';

import Box from '@mui/material/Box';
import LinearProgress from '@mui/material/LinearProgress';
import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import NextLink from 'next/link';
import type React from 'react';
import { useOverviewHrefMarker, useOverviewMonth } from '@/app/components/dashboard/overview-month';
import { PrivateAmount } from '@/app/components/ui/private-amount';
import { formatMoney } from '@/app/lib/format-money';
import { tokens } from '@/lib/theme-tokens';
import type { Goal } from '../hooks/useGoals';
import { GoalAccountNote } from './GoalAccountNote';
import { GoalCoverThumb } from './GoalCoverThumb';

interface GoalCardProps {
  goal: Goal;
  locale: string;
  labels: {
    reached: string;
    remaining: string;
  };
  /** An extra line under the progress bar, e.g. what the goal got this month. */
  note?: React.ReactNode;
  /** The card's buttons. A read-only card simply passes none. */
  actions?: React.ReactNode;
}

export function GoalCard({ goal, locale, labels, note, actions }: GoalCardProps) {
  const money = (value: number) => formatMoney(value, goal.currency, locale);
  // On the dashboard the goal opens on the month in view, as the card shows it.
  const shown = useOverviewMonth();
  const href = useOverviewHrefMarker()(
    shown ? `/goals/${goal.id}?month=${shown.month}` : `/goals/${goal.id}`,
  );

  return (
    <Box
      sx={{
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: tokens.radius.md,
        bgcolor: 'background.paper',
        p: 2.5,
      }}
    >
      <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: 0 }}>
          <GoalCoverThumb cover={goal.cover} size={56} alt={goal.name} />
          <Box sx={{ minWidth: 0 }}>
            <Link
              component={NextLink}
              href={href}
              underline="hover"
              color="inherit"
              variant="body1"
              noWrap
              sx={{
                fontWeight: 600,
                display: 'block',
              }}
            >
              {goal.name}
            </Link>
            {goal.targetDate && (
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                {goal.targetDate}
              </Typography>
            )}
          </Box>
        </Box>
        <Typography
          variant="body1"
          sx={{
            fontWeight: 600,
          }}
        >
          <PrivateAmount>
            {goal.currentAmount === null ? '—' : money(goal.currentAmount)}
          </PrivateAmount>{' '}
          <Typography component="span" variant="body2" sx={{ color: 'text.secondary' }}>
            / <PrivateAmount>{money(goal.targetAmount)}</PrivateAmount>
          </Typography>
        </Typography>
      </Box>

      {/* Unknown progress has no bar: an empty one would read as nothing saved. */}
      {goal.percent === null ? (
        <Box sx={{ height: 8, my: 1.5 }} />
      ) : (
        <LinearProgress
          variant="determinate"
          // The bar stops at full even when the goal is overshot; the numbers
          // above it still show the real amount.
          value={Math.min(goal.percent, 100)}
          color={goal.isReached ? 'success' : 'primary'}
          sx={{ height: 8, borderRadius: tokens.radius.full, my: 1.5 }}
        />
      )}

      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 1,
          flexWrap: 'wrap',
        }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Typography
            variant="body2"
            sx={{ color: goal.isReached ? 'success.main' : 'text.secondary' }}
          >
            {goal.isReached ? (
              labels.reached
            ) : (
              <>
                <PrivateAmount>
                  {goal.remaining === null ? '—' : money(goal.remaining)}
                </PrivateAmount>{' '}
                {labels.remaining} · {goal.percent === null ? '—' : `${goal.percent}%`}
              </>
            )}
          </Typography>
          {note && (
            <Typography variant="caption" sx={{ display: 'block', color: 'success.main' }}>
              {note}
            </Typography>
          )}
          <GoalAccountNote account={goal.account} goalCurrency={goal.currency} />
        </Box>

        {actions && <Box sx={{ display: 'flex', gap: 1 }}>{actions}</Box>}
      </Box>
    </Box>
  );
}
