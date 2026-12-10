// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Goal } from '../hooks/useGoals';
import { GoalCard } from './GoalCard';

const LABELS = { reached: 'Reached', remaining: 'to go' };

const goal = (overrides: Partial<Goal>): Goal => ({
  id: 'goal-1',
  name: 'Trip fund',
  targetAmount: 1000,
  currency: 'USD',
  targetDate: null,
  currentAmount: 250,
  remaining: 750,
  percent: 25,
  isReached: false,
  cover: null,
  account: null,
  ...overrides,
});

describe('GoalCard', () => {
  it('shows the saved amount and what is left', () => {
    render(<GoalCard goal={goal({})} locale="en" labels={LABELS} />);

    expect(screen.getByText(/\$250/)).toBeInTheDocument();
    expect(screen.getByText(/\$750/)).toBeInTheDocument();
    expect(screen.getByText(/25%/)).toBeInTheDocument();
  });

  it('shows dashes, not zeros, when the followed account has no rate', () => {
    render(
      <GoalCard
        goal={goal({ currentAmount: null, remaining: null, percent: null })}
        locale="en"
        labels={LABELS}
      />,
    );

    expect(screen.queryByText(/\$0/)).toBeNull();
    expect(screen.queryByText(/0%/)).toBeNull();
    expect(screen.getAllByText(/—/).length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByRole('progressbar')).toBeNull();
  });
});
