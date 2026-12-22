'use client';

import Box from '@mui/material/Box';
import LinearProgress from '@mui/material/LinearProgress';
import Typography from '@mui/material/Typography';
import type React from 'react';
import { SetRateLink } from '@/app/(main)/dashboard/components/MissingRatesBanner';
import { PrivateAmount } from '@/app/components/ui/private-amount';
import type { GoalPurchase, MissingRate } from '@/app/lib/contracts';
import type { GoalFlowResponse } from '@/app/lib/goals-api';
import { tokens } from '@/lib/theme-tokens';
import { PurchaseLine } from '../../components/PurchaseLine';
import { formatGoalDate } from './goal-dates';

export interface GoalProgressHeaderProps {
  goal: GoalFlowResponse['goal'];
  labels: { reached: string; remaining: string };
  locale: string;
  formatAmount: (value: number) => string;
  /** The response's `missing`: the day a rate is needed from. */
  missing?: readonly MissingRate[];
  /** What a goal marked done was spent on: shown instead of its progress. */
  purchase?: GoalPurchase | null;
  /** The goal's own currency, which the purchase is added up in. */
  currency?: string;
}

export function GoalProgressHeader({
  goal,
  labels,
  locale,
  formatAmount,
  missing,
  purchase,
  currency,
}: GoalProgressHeaderProps): React.JSX.Element {
  if (purchase && currency) {
    return (
      <Box sx={{ mb: 3 }}>
        <Typography variant="h5" sx={{ fontWeight: 500, mb: 1 }}>
          {goal.name}
        </Typography>
        <Typography variant="body1">
          <PurchaseLine purchase={purchase} currency={currency} />
        </Typography>
      </Box>
    );
  }
  const isReached = goal.remaining === 0;
  const unknown = goal.currentAmount === null || goal.remaining === null;

  return (
    <Box sx={{ mb: 3 }}>
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          gap: 2,
          flexWrap: 'wrap',
        }}
      >
        <Typography
          variant="h5"
          sx={{
            fontWeight: 500,
          }}
        >
          {goal.name}
        </Typography>
        <Typography
          variant="body1"
          sx={{
            fontWeight: 500,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          <PrivateAmount>
            {goal.currentAmount === null ? '—' : formatAmount(goal.currentAmount)}
          </PrivateAmount>{' '}
          <Typography component="span" variant="body2" sx={{ color: 'text.secondary' }}>
            / <PrivateAmount>{formatAmount(goal.targetAmount)}</PrivateAmount>
          </Typography>
        </Typography>
      </Box>

      {/* Unknown progress has no bar: an empty one would read as nothing saved. */}
      {unknown ? (
        <Box sx={{ height: 6, my: 1.5 }} />
      ) : (
        <LinearProgress
          aria-label={goal.name}
          variant="determinate"
          // The bar stops at full even when the goal is overshot; the numbers
          // above it still show the real amount.
          value={progressPercent(goal.currentAmount as number, goal.targetAmount)}
          sx={{
            height: 6,
            borderRadius: tokens.radius.full,
            my: 1.5,
            bgcolor: 'var(--icon-badge-bg)',
            '& .MuiLinearProgress-bar': {
              borderRadius: tokens.radius.full,
              bgcolor: isReached ? 'var(--money-up)' : 'var(--primary)',
            },
          }}
        />
      )}

      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {unknown ? (
          <>
            — <SetRateLink gaps={missing} />
          </>
        ) : isReached ? (
          labels.reached
        ) : (
          <>
            <PrivateAmount>{formatAmount(goal.remaining ?? 0)}</PrivateAmount> {labels.remaining}
          </>
        )}
        {goal.targetDate ? ` · ${formatGoalDate(goal.targetDate, locale)}` : ''}
      </Typography>
    </Box>
  );
}

function progressPercent(current: number, target: number): number {
  return target > 0 ? Math.min((current / target) * 100, 100) : 0;
}
