// @vitest-environment jsdom
import { render } from '@testing-library/react';
import type React from 'react';
import { describe, expect, it, vi } from 'vitest';
import GoalDetailPage from './page';

const stripProps = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'goal-1' }) }));
// Months from the 20th, on 23 December 2026: the current period is January 2027.
vi.mock('./hooks/useMonthParam', () => ({
  useMonthParam: () => ({ month: new Date(2027, 0, 1), present: '2027-01', changeMonth: vi.fn() }),
}));
vi.mock('./hooks/useGoalFlow', () => ({
  useGoalFlow: () => ({
    isPending: false,
    error: null,
    data: {
      currency: 'EUR',
      goal: { id: 'goal-1', name: 'New bike' },
      plannedTotal: 100,
      actualTotal: 40,
      missing: [],
      budgets: [{ id: 'b-1' }],
      excluded: { cashAmount: 0, cashEntryCount: 0 },
    },
  }),
}));
vi.mock('./hooks/useGoalPlan', () => ({ useGoalPlan: () => ({ isPending: false }) }));
vi.mock('./hooks/useGoalItems', () => ({ useGoalItems: () => ({ isPending: false }) }));
vi.mock('./hooks/useGoalDetail', () => ({ useGoalDetail: () => ({ removing: false }) }));
vi.mock('./components/GoalProgressHeader', () => ({ GoalProgressHeader: () => null }));
vi.mock('./components/GoalBudgetList', () => ({ GoalBudgetList: () => null }));
vi.mock('./components/GoalFlowSankey', () => ({
  GoalFlowSankey: ({ action }: { action?: React.ReactNode }) => <div>{action}</div>,
}));
vi.mock('../../dashboard/components/MonthStrip', () => ({
  MonthStrip: (props: Record<string, unknown>) => {
    stripProps(props);
    return null;
  },
}));

describe('GoalDetailPage month strip', () => {
  it('lets the strip pick up to the current period, not the calendar month', () => {
    render(<GoalDetailPage />);

    expect(stripProps).toHaveBeenLastCalledWith(
      expect.objectContaining({ current: '2027-01', displayMonth: new Date(2027, 0, 1) }),
    );
  });
});
