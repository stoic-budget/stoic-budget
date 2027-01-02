// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GoalItemsResponse, GoalWithProgress, TransactionGoalLink } from '@/app/lib/contracts';
import { apiResponse } from '@/app/test/api-response';
import { createTestQueryClient, renderWithQuery } from '@/app/test/query-wrapper';
import { selectOption } from '@/app/test/select';
import { GoalLinkField } from './GoalLinkField';

const apiGet = vi.hoisted(() => vi.fn());
const apiPut = vi.hoisted(() => vi.fn());

vi.mock('@/app/lib/api', () => ({ default: { get: apiGet, put: apiPut } }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('react-hot-toast', () => ({ default: { error: vi.fn() } }));

const GOAL_NAME = 'Lisbon workation';

const goal: GoalWithProgress = {
  id: 'goal-1',
  name: GOAL_NAME,
  targetAmount: 1000,
  currency: 'USD',
  targetDate: null,
  currentAmount: 100,
  remaining: 900,
  percent: 10,
  isReached: false,
  completedAt: null,
  createdAt: '2026-10-01T10:00:00.000Z',
  cover: null,
  account: null,
};

const unlinked: TransactionGoalLink = { goal: null, amount: null, itemId: null };
const linked = (itemId: string | null = null): TransactionGoalLink => ({
  goal: { id: goal.id, name: GOAL_NAME, currency: 'USD' },
  amount: -2.97,
  itemId,
});

const items: GoalItemsResponse = {
  currency: 'USD',
  items: [
    {
      id: 'item-1',
      name: 'Flights',
      estimatedAmount: 300,
      actualAmount: null,
      currency: 'USD',
      dueMonth: null,
      status: 'planned',
      note: null,
      createdAt: '2026-10-01T10:00:00.000Z',
    },
  ],
  summary: {
    estimatedTotal: 300,
    committedTotal: 300,
    paidTotal: 0,
    outstanding: 300,
    targetAmount: 1000,
    unallocated: 700,
    missing: [],
  },
};

/** The server's link: a PUT changes it, so the refetch after a save reads the new one. */
function answer(initial: TransactionGoalLink) {
  let stored = initial;
  apiGet.mockImplementation(async (url: string) => {
    if (url === '/goals') return apiResponse([goal]);
    if (url === '/goals/goal-1/items') return apiResponse(items);
    return apiResponse(stored);
  });
  return (next: TransactionGoalLink) => {
    apiPut.mockImplementationOnce(async () => {
      stored = next;
      return apiResponse(next);
    });
  };
}

describe('GoalLinkField', () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiPut.mockReset();
  });

  it('does not offer a goal that follows an account: its progress is the balance', async () => {
    const following: GoalWithProgress = {
      ...goal,
      id: 'goal-2',
      name: 'ACME Savings goal',
      account: { id: 'w1', name: 'ACME Savings', currency: 'USD', balance: 50, status: 'following' },
    };
    const archived: GoalWithProgress = {
      ...following,
      id: 'goal-3',
      name: 'Old savings goal',
      account: { id: 'w2', name: 'ACME Old', currency: 'USD', balance: 0, status: 'archived' },
    };
    apiGet.mockImplementation(async (url: string) =>
      url === '/goals' ? apiResponse([goal, following, archived]) : apiResponse(unlinked),
    );
    renderWithQuery(<GoalLinkField transactionId="tx-1" />);
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Goal' })).not.toHaveAttribute('aria-disabled'),
    );

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Goal' }));
    const list = within(await screen.findByRole('listbox'));
    expect(list.getByText(GOAL_NAME)).toBeInTheDocument();
    // An archived account hands the goal back to its contributions.
    expect(list.getByText('Old savings goal')).toBeInTheDocument();
    expect(list.queryByText('ACME Savings goal')).toBeNull();
  });

  it('says to approve first while there is no transaction to count', async () => {
    answer(unlinked);
    renderWithQuery(<GoalLinkField transactionId={null} />);

    expect(
      await screen.findByText('Approve the receipt to count it toward a goal'),
    ).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Goal' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('counts the transaction toward the picked goal and says what it takes out', async () => {
    answer(unlinked)(linked());
    renderWithQuery(<GoalLinkField transactionId="tx-1" />);
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Goal' })).not.toHaveAttribute('aria-disabled'),
    );

    selectOption(screen.getByRole('combobox', { name: 'Goal' }), GOAL_NAME);

    await waitFor(() =>
      expect(apiPut).toHaveBeenCalledWith('/transactions/tx-1/goal', { goalId: 'goal-1' }),
    );
    expect(await screen.findByText(`Takes $2.97 out of ${GOAL_NAME}`)).toBeInTheDocument();
  });

  it('offers the planned cost lines of a goal that holds too little (#1937)', async () => {
    answer(unlinked);
    apiPut.mockRejectedValueOnce({
      isAxiosError: true,
      response: { data: { error: { code: 'GOAL_WITHDRAWAL_OVER_SAVED' } } },
    });
    renderWithQuery(<GoalLinkField transactionId="tx-1" />);
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Goal' })).not.toHaveAttribute('aria-disabled'),
    );

    selectOption(screen.getByRole('combobox', { name: 'Goal' }), GOAL_NAME);
    expect(await screen.findByText(/Pick the planned cost line it pays/)).toBeInTheDocument();
    selectOption(screen.getByRole('combobox', { name: 'Cost line' }), 'Flights');

    await waitFor(() =>
      expect(apiPut).toHaveBeenLastCalledWith('/transactions/tx-1/goal', {
        goalId: 'goal-1',
        goalItemId: 'item-1',
      }),
    );
  });

  it('keeps the other link when backing out of a refused goal', async () => {
    const other = { ...goal, id: 'goal-2', name: 'ACME Bike' };
    apiGet.mockImplementation(async (url: string) => {
      if (url === '/goals') return apiResponse([goal, other]);
      if (url.endsWith('/items')) return apiResponse(items);
      return apiResponse(linked());
    });
    apiPut.mockRejectedValueOnce({
      isAxiosError: true,
      response: { data: { error: { code: 'GOAL_WITHDRAWAL_OVER_SAVED' } } },
    });
    renderWithQuery(<GoalLinkField transactionId="tx-1" />);
    await screen.findByText(`Takes $2.97 out of ${GOAL_NAME}`);

    selectOption(screen.getByRole('combobox', { name: 'Goal' }), other.name);
    const refusedHint = await screen.findByText(/more than the goal has saved/);
    expect(refusedHint).toHaveTextContent(`Takes $2.97 out of ${GOAL_NAME}`);
    selectOption(screen.getByRole('combobox', { name: 'Goal' }), 'Not counted toward a goal');

    await waitFor(() => expect(screen.queryByText(/more than the goal has saved/)).toBeNull());
    expect(apiPut).toHaveBeenCalledTimes(1);
  });

  it('forgets a refusal once the amount is saved again', async () => {
    answer(unlinked);
    apiPut.mockRejectedValueOnce({
      isAxiosError: true,
      response: { data: { error: { code: 'GOAL_WITHDRAWAL_OVER_SAVED' } } },
    });
    const client = createTestQueryClient();
    const field = (syncKey: string) => (
      <QueryClientProvider client={client}>
        <GoalLinkField transactionId="tx-1" syncKey={syncKey} />
      </QueryClientProvider>
    );
    const view = render(field('800|expense|USD'));
    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'Goal' })).not.toHaveAttribute('aria-disabled'),
    );
    selectOption(screen.getByRole('combobox', { name: 'Goal' }), GOAL_NAME);
    await screen.findByText(/more than the goal has saved/);

    view.rerender(field('50|expense|USD'));

    await waitFor(() => expect(screen.queryByText(/more than the goal has saved/)).toBeNull());
  });

  it("marks one of the linked goal's cost lines paid", async () => {
    answer(linked())(linked('item-1'));
    renderWithQuery(<GoalLinkField transactionId="tx-1" />);

    selectOption(await screen.findByRole('combobox', { name: 'Cost line' }), 'Flights');

    await waitFor(() =>
      expect(apiPut).toHaveBeenCalledWith('/transactions/tx-1/goal', {
        goalId: 'goal-1',
        goalItemId: 'item-1',
      }),
    );
  });
});
