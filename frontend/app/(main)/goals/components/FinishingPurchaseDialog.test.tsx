// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { peekManualPrefill } from '@/app/lib/manual-expense-prefill';
import { apiResponse } from '@/app/test/api-response';
import { renderWithQuery } from '@/app/test/query-wrapper';
import type { Goal } from '../hooks/useGoals';
import { FinishingPurchaseDialog } from './FinishingPurchaseDialog';

const apiGet = vi.hoisted(() => vi.fn());
const apiPut = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());

vi.mock('@/app/lib/api', () => ({ default: { get: apiGet, put: apiPut } }));
vi.mock('@/app/hooks/useWorkspaceId', () => ({ useWorkspaceId: () => 'ws-1' }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('react-hot-toast', () => ({ default: { error: vi.fn() } }));

const goal = { id: 'goal-1', name: 'ACME Camera', targetAmount: 900, currency: 'EUR' } as Goal;
const row = { id: 'tx-1', date: '2026-12-01', name: 'ACME Store', amount: 880, currency: 'EUR' };

describe('FinishingPurchaseDialog', () => {
  const onClose = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    apiGet.mockImplementation(async () => apiResponse([row]));
    apiPut.mockImplementation(async () => apiResponse({}));
  });

  const open = () => renderWithQuery(<FinishingPurchaseDialog goal={goal} onClose={onClose} />);

  it.each(['Skip', 'Close modal'])('sends nothing on %s', async name => {
    open();
    await screen.findByText('ACME Store');

    fireEvent.click(screen.getByRole('button', { name }));

    expect(onClose).toHaveBeenCalled();
    expect(apiPut).not.toHaveBeenCalled();
  });

  it('links the picked expense to the goal and closes', async () => {
    open();

    fireEvent.click(await screen.findByRole('button', { name: /ACME Store/ }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(apiPut).toHaveBeenCalledWith('/transactions/tx-1/goal', { goalId: 'goal-1' });
  });

  it('opens the manual expense form filled with the goal', async () => {
    apiGet.mockImplementation(async () => apiResponse([]));
    open();
    await screen.findByText('No recent expense is close to the target amount.');

    fireEvent.click(screen.getByRole('button', { name: 'Add expense' }));

    expect(peekManualPrefill()).toMatchObject({
      amount: '900',
      currency: 'EUR',
      description: 'ACME Camera',
      goalId: 'goal-1',
    });
    expect(push).toHaveBeenCalledWith('/statements/submit?openExpenseDrawer=manual&duplicate=1');
  });
});
