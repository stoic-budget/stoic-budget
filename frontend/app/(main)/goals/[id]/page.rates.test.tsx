// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { expectRateLink } from '@/app/test/rate-link';
import GoalDetailPage from './page';

vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'goal-1' }) }));
vi.mock('./hooks/useMonthParam', () => ({
  useMonthParam: () => ({ month: new Date(2026, 10, 1), changeMonth: vi.fn() }),
}));
vi.mock('./hooks/useGoalFlow', () => ({
  useGoalFlow: () => ({
    isPending: false,
    error: null,
    data: {
      currency: 'EUR',
      goal: { id: 'goal-1', name: 'New bike' },
      plannedTotal: null,
      actualTotal: null,
      missing: [{ currency: 'XTS', firstDay: '2026-03-04' }],
      budgets: [],
      excluded: { cashAmount: 0, cashEntryCount: 0 },
    },
  }),
}));
vi.mock('./hooks/useGoalPlan', () => ({ useGoalPlan: () => ({ isPending: false }) }));
vi.mock('./hooks/useGoalItems', () => ({ useGoalItems: () => ({ isPending: false }) }));
vi.mock('./hooks/useGoalDetail', () => ({ useGoalDetail: () => ({ removing: false }) }));
vi.mock('./components/GoalProgressHeader', () => ({ GoalProgressHeader: () => null }));
vi.mock('./components/GoalFlowSankey', () => ({ GoalFlowSankey: () => null }));

describe('GoalDetailPage and a missing rate', () => {
  it('names the currency behind the totals and offers its first missing day', () => {
    render(<GoalDetailPage />);

    expect(screen.getByRole('status')).toHaveTextContent('XTS');
    expectRateLink('2026-03-04');
  });
});
