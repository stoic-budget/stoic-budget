'use client';

import Box from '@mui/material/Box';
import LinearProgress from '@mui/material/LinearProgress';
import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import NextLink from 'next/link';
import type React from 'react';
import {
  useOverviewHrefMarker,
  useOverviewMonth,
  useShowsOtherMonth,
} from '@/app/components/dashboard/overview-month';
import { PrivateAmount } from '@/app/components/ui/private-amount';
import { localToday } from '@/app/lib/local-today';
import { tokens } from '@/lib/theme-tokens';
import { formatGoalDate, formatGoalMoment } from '../[id]/components/goal-dates';
import type { Goal } from '../hooks/useGoals';
import { GoalAccountNote } from './GoalAccountNote';
import { GoalCoverThumb } from './GoalCoverThumb';
import { CENTS_BELOW, formatGoalMoney } from './goal-money';

interface GoalCardProps {
  goal: Goal;
  locale: string;
  labels: {
    reached: string;
    remaining: string;
    /** "Deadline: {date}". */
    deadline: string;
    /** "Deadline passed: {date}". */
    deadlinePassed: string;
    /** "Completed {date}". Given where a goal marked done is shown in place of its progress. */
    completedOn?: string;
  };
  /** An extra line under the progress bar, e.g. what the goal got this month. */
  note?: React.ReactNode;
  /** The card's buttons. A read-only card simply passes none. */
  actions?: React.ReactNode;
}

export function GoalCard({ goal, locale, labels, note, actions }: GoalCardProps) {
  const money = (value: number) => formatGoalMoney(value, goal.currency, locale);
  // In whole units what is saved rounds down and what is left up: together they still make the goal.
  const inCents = goal.targetAmount < CENTS_BELOW;
  const saved =
    goal.currentAmount === null
      ? null
      : inCents
        ? goal.currentAmount
        : Math.floor(goal.currentAmount);
  const left =
    goal.remaining === null ? null : inCents ? goal.remaining : Math.ceil(goal.remaining);
  // The day itself is not late, and a reached goal missed nothing. Unsaid where "reached" is
  // not known for today: another month's card, or progress with no rate.
  const otherMonth = useShowsOtherMonth();
  // A goal marked done has no bar and no deadline: after the purchase a followed account
  // says nothing about it, and nothing is due any more.
  const doneOn =
    goal.completedAt && labels.completedOn
      ? labels.completedOn.replace('{date}', formatGoalMoment(goal.completedAt, locale))
      : null;
  const late =
    !(otherMonth || goal.isReached) &&
    goal.percent !== null &&
    goal.targetDate !== null &&
    goal.targetDate < localToday();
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
                fontWeight: 500,
                display: 'block',
              }}
            >
              {goal.name}
            </Link>
            {goal.targetDate && !doneOn && (
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                {(late ? labels.deadlinePassed : labels.deadline).replace(
                  '{date}',
                  formatGoalDate(goal.targetDate, locale),
                )}
              </Typography>
            )}
          </Box>
        </Box>
        <Typography
          variant="body1"
          sx={{
            fontWeight: 500,
          }}
        >
          {doneOn ? (
            <PrivateAmount>{money(goal.targetAmount)}</PrivateAmount>
          ) : (
            <>
              <PrivateAmount>{saved === null ? '—' : money(saved)}</PrivateAmount>{' '}
              <Typography component="span" variant="body2" sx={{ color: 'text.secondary' }}>
                / <PrivateAmount>{money(goal.targetAmount)}</PrivateAmount>
              </Typography>
            </>
          )}
        </Typography>
      </Box>

      {/* Unknown progress has no bar: an empty one would read as nothing saved. */}
      {goal.percent === null || doneOn ? (
        <Box sx={{ height: 8, my: 1.5 }} />
      ) : (
        <LinearProgress
          aria-label={goal.name}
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
            sx={{ color: goal.isReached || doneOn ? 'success.main' : 'text.secondary' }}
          >
            {doneOn ? (
              doneOn
            ) : goal.isReached ? (
              labels.reached
            ) : (
              <>
                <PrivateAmount>{left === null ? '—' : money(left)}</PrivateAmount>{' '}
                {labels.remaining} · {/* Down, not to the nearest: 99.9% is not a reached goal. */}
                {goal.percent === null ? '—' : `${Math.min(99, Math.floor(goal.percent))}%`}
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

        {/* Four buttons do not fit one phone row: they wrap instead of running off the card. */}
        {actions && (
          <Box
            className="seneca-goal-card__actions"
            sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}
          >
            {actions}
          </Box>
        )}
      </Box>
    </Box>
  );
}
