// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import GoalsPage from './page';

const base = {
  targetAmount: 1000,
  currency: 'EUR',
  targetDate: '2026-01-31',
  currentAmount: 400,
  remaining: 600,
  percent: 40,
  isReached: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  cover: null,
  account: null,
  completedAt: null,
};

const goals = [
  { ...base, id: 'saving', name: 'ACME Bike' },
  { ...base, id: 'there', name: 'ACME Tent', currentAmount: 1000, remaining: 0, percent: 100, isReached: true },
  // Spent from its account after the purchase: short again, and done all the same.
  { ...base, id: 'bought', name: 'ACME Camera', completedAt: '2026-11-02T10:00:00.000Z' },
];

const setCompleted = vi.fn(async (_id: string, _completed: boolean) => true);

vi.mock('./hooks/useGoals', () => ({
  EMPTY_GOAL_FORM: { name: '', targetAmount: 0, targetDate: '', walletId: null },
  useGoals: () => ({
    goals,
    isPending: false,
    isFetching: false,
    error: null,
    saving: false,
    createGoal: vi.fn(),
    updateGoal: vi.fn(),
    deleteGoal: vi.fn(),
    setCompleted,
    addContribution: vi.fn(),
  }),
}));
vi.mock('./components/FinishingPurchaseDialog', () => ({
  FinishingPurchaseDialog: ({ goal }: { goal: { name: string } }) => (
    <div role="dialog">{goal.name}</div>
  ),
}));
vi.mock('@/app/components/ui/page-title', () => ({ PageTitle: () => null }));
vi.mock('@/app/components/versions/ReadOnlyHint', () => ({ ReadOnlyHint: () => null }));
vi.mock('@/app/components/mobile/quick-actions-store', () => ({ useQuickActions: () => {} }));
vi.mock('./components/GoalFormDrawer', () => ({ GoalFormDrawer: () => null }));
vi.mock('./components/ContributionDrawer', () => ({ ContributionDrawer: () => null }));
vi.mock('@/app/contexts/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentWorkspace: { currency: 'EUR' } }),
}));
vi.mock('./hooks/useFollowableAccounts', () => ({ useFollowableAccounts: () => [] }));

describe('GoalsPage with goals marked done', () => {
  it('offers Mark done on each open goal, filled once the money is there', () => {
    render(<GoalsPage />);

    const buttons = screen.getAllByRole('button', { name: 'Mark done' });
    expect(buttons).toHaveLength(2);
    expect(buttons[0]).not.toHaveClass('MuiButton-contained');
    expect(buttons[1]).toHaveClass('MuiButton-contained');

    fireEvent.click(buttons[0]);
    expect(setCompleted).toHaveBeenCalledWith('saving', true);
  });

  it('folds the done goal away, without its bar or deadline, and reopens it', () => {
    render(<GoalsPage />);

    // Not among the open cards: no progress bar is drawn for it.
    expect(screen.queryByRole('progressbar', { name: 'ACME Camera' })).toBeNull();
    const toggle = screen.getByRole('button', { name: 'Completed (1)' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(toggle);
    const section = document.getElementById('completed-goals') as HTMLElement;
    expect(within(section).getByText('ACME Camera')).toBeInTheDocument();
    expect(within(section).getByText(/Completed .*2026/)).toBeInTheDocument();
    expect(within(section).queryByText(/Deadline/)).toBeNull();
    expect(within(section).queryByRole('button', { name: 'Add money' })).toBeNull();

    fireEvent.click(within(section).getByRole('button', { name: 'Reopen' }));
    expect(setCompleted).toHaveBeenCalledWith('bought', false);
  });

  it('asks about the purchase once a goal is done, unless one is linked already', async () => {
    const saving = goals[0] as (typeof goals)[number] & { purchase?: unknown };
    setCompleted.mockImplementation(async () => {
      saving.completedAt = '2026-12-01T10:00:00.000Z';
      return true;
    });
    render(<GoalsPage />);

    fireEvent.click(screen.getAllByRole('button', { name: 'Mark done' })[0]);
    expect(await screen.findByRole('dialog')).toHaveTextContent('ACME Bike');

    saving.completedAt = null;
    setCompleted.mockReset();
  });
});
