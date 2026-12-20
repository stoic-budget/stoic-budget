// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQuery } from '@/app/test/query-wrapper';
import { OwnAccountMoveSection } from './OwnAccountMoveSection';
import type { Transaction } from './types';

const put = vi.hoisted(() => vi.fn());
vi.mock('@/app/lib/api', () => ({ default: { put } }));
vi.mock('@/app/lib/invalidate-document-lists', () => ({ invalidateFinancialData: vi.fn() }));

const row = (over: Partial<Transaction>): Transaction =>
  ({
    id: 'tx-1',
    transactionType: 'expense',
    transferPairId: null,
    excludedFromBudgets: false,
    ...over,
  }) as Transaction;

describe('OwnAccountMoveSection', () => {
  beforeEach(() => {
    put.mockReset();
    put.mockResolvedValue({});
  });

  it('marks an expense as moved, with the account name', async () => {
    renderWithQuery(<OwnAccountMoveSection transaction={row({})} />);
    fireEvent.click(screen.getByText('Moved to my own account (not tracked here)'));
    fireEvent.change(screen.getByLabelText('Account name (optional)'), {
      target: { value: 'Savings at Example Bank' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(put).toHaveBeenCalledWith('/transactions/tx-1', {
        movedToOwnAccount: true,
        ownAccountName: 'Savings at Example Bank',
      }),
    );
  });

  it('says where it went and counts it as spending again on request', async () => {
    renderWithQuery(
      <OwnAccountMoveSection
        transaction={row({
          movedToOwnAccount: true,
          excludedFromBudgets: true,
          ownAccountName: 'Savings at Example Bank',
        })}
      />,
    );
    expect(screen.getByText('Moved to Savings at Example Bank. Not counted as spending.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Count it as spending again' }));
    await waitFor(() =>
      expect(put).toHaveBeenCalledWith('/transactions/tx-1', { movedToOwnAccount: false }),
    );
  });

  it('is not offered for income or a transfer leg', () => {
    const { container } = renderWithQuery(
      <OwnAccountMoveSection transaction={row({ transactionType: 'income' })} />,
    );
    expect(container.textContent).toBe('');
    const paired = renderWithQuery(
      <OwnAccountMoveSection transaction={row({ transferPairId: 'pair-1' })} />,
    );
    expect(paired.container.textContent).toBe('');
  });
});
