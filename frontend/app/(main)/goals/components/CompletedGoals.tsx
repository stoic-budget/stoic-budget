'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Collapse from '@mui/material/Collapse';
import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import NextLink from 'next/link';
import { useState } from 'react';
import { ChevronDown, ChevronRight } from '@/app/components/icons';
import { PrivateAmount } from '@/app/components/ui/private-amount';
import { tokens } from '@/lib/theme-tokens';
import { formatGoalMoment } from '../[id]/components/goal-dates';
import type { Goal } from '../hooks/useGoals';
import { GoalCoverThumb } from './GoalCoverThumb';
import { formatGoalMoney } from './goal-money';
import { PurchaseLine } from './PurchaseLine';

interface CompletedGoalsProps {
  goals: Goal[];
  locale: string;
  labels: {
    /** "Completed ({count})". */
    section: string;
    /** "Completed {date}". */
    completedOn: string;
    reopen: string;
  };
  onReopen: (goal: Goal) => void;
}

/**
 * The goals someone marked done, folded away under the open ones. No progress
 * bar: after the purchase a followed account's balance says nothing about the
 * goal any more, so the card shows only what it was for and when it ended.
 */
export function CompletedGoals({ goals, locale, labels, onReopen }: CompletedGoalsProps) {
  const [open, setOpen] = useState(false);
  if (goals.length === 0) return null;

  return (
    <Box component="section" sx={{ mt: 4 }}>
      <Button
        onClick={() => setOpen(value => !value)}
        aria-expanded={open}
        aria-controls="completed-goals"
        sx={{ color: 'var(--text-muted)', px: 1, ml: -1 }}
      >
        {open ? <ChevronDown size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
        {labels.section.replace('{count}', String(goals.length))}
      </Button>
      <Collapse in={open} id="completed-goals">
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, mt: 1.5 }}>
          {goals.map(goal => (
            <Box
              key={goal.id}
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1.5,
                flexWrap: 'wrap',
                border: '1px solid',
                borderColor: 'divider',
                borderRadius: tokens.radius.md,
                bgcolor: 'background.paper',
                p: 2,
              }}
            >
              <GoalCoverThumb cover={goal.cover} size={40} alt={goal.name} />
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Link
                  component={NextLink}
                  href={`/goals/${goal.id}`}
                  underline="hover"
                  color="inherit"
                  noWrap
                  sx={{ display: 'block', fontWeight: 500 }}
                >
                  {goal.name}
                </Link>
                <Typography variant="body2" sx={{ color: 'var(--text-muted)' }}>
                  {goal.purchase ? (
                    <PurchaseLine purchase={goal.purchase} currency={goal.currency} />
                  ) : (
                    <>
                      <PrivateAmount>
                        {formatGoalMoney(goal.targetAmount, goal.currency, locale)}
                      </PrivateAmount>
                      {goal.completedAt
                        ? ` · ${labels.completedOn.replace('{date}', formatGoalMoment(goal.completedAt, locale))}`
                        : ''}
                    </>
                  )}
                </Typography>
              </Box>
              <Button size="small" onClick={() => onReopen(goal)}>
                {labels.reopen}
              </Button>
            </Box>
          ))}
        </Box>
      </Collapse>
    </Box>
  );
}
