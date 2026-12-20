// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TransferCandidates } from './TransferCandidates';
import type { Transaction } from './types';

vi.mock('@/app/lib/use-payee-name', () => ({ usePayeeName: () => (name: string) => name }));
vi.mock('@/app/contexts/CurrencyDisplayContext', () => ({
  useCurrencyDisplay: () => ({ workspaceCurrency: 'EUR' }),
}));

const row = (overrides: Partial<Transaction>): Transaction =>
  ({
    id: 'tx-1',
    amount: -500,
    currency: 'EUR',
    transactionType: 'expense',
    transactionDate: '2026-12-14',
    counterpartyName: 'Example Bank - Transfer',
    ...overrides,
  }) as Transaction;

const show = (candidate: Transaction, onLinkTransfer = vi.fn()) => {
  render(
    <TransferCandidates
      transaction={row({})}
      candidates={[candidate]}
      mode="transfer"
      saving={false}
      onLinkTransfer={onLinkTransfer}
      onLinkReimbursement={vi.fn()}
      onCancel={vi.fn()}
    />,
  );
  return onLinkTransfer;
};

describe('TransferCandidates', () => {
  it('offers to book what a transfer lost on the way as a fee, and links with it', () => {
    const link = show(row({ id: 'tx-2', amount: 497.5, transactionType: 'income' }));

    fireEvent.click(screen.getByText(/difference as a fee/));

    expect(link).toHaveBeenCalledWith('tx-2', true);
    expect(screen.getByText(/2\.50/)).toBeTruthy();
  });

  it('offers no fee for equal amounts, a large gap, or another currency', () => {
    for (const candidate of [
      row({ amount: 500, transactionType: 'income' }),
      row({ amount: 300, transactionType: 'income' }),
      row({ amount: 497.5, transactionType: 'income', currency: 'USD' }),
    ]) {
      const { unmount } = render(
        <TransferCandidates
          transaction={row({})}
          candidates={[candidate]}
          mode="transfer"
          saving={false}
          onLinkTransfer={vi.fn()}
          onLinkReimbursement={vi.fn()}
          onCancel={vi.fn()}
        />,
      );
      expect(screen.queryByText(/difference as a fee/)).toBeNull();
      unmount();
    }
  });

  it('links without a fee from the plain line', () => {
    const link = show(row({ id: 'tx-2', amount: 497.5, transactionType: 'income' }));

    fireEvent.click(screen.getAllByRole('button')[0]);

    expect(link).toHaveBeenCalledWith('tx-2', false);
  });
});
