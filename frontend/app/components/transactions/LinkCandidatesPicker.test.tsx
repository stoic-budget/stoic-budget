// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LinkCandidatesPicker } from './LinkCandidatesPicker';
import type { Transaction } from './types';

vi.mock('@/app/contexts/CurrencyDisplayContext', () => ({
  useCurrencyDisplay: () => ({ workspaceCurrency: 'EUR' }),
}));

const expense = (id: string, counterpartyName: string, debit: number): Transaction => ({
  id,
  transactionDate: '2026-06-01',
  counterpartyName,
  paymentPurpose: '',
  debit,
  credit: 0,
  amount: -debit,
  currency: 'EUR',
  transactionType: 'expense',
});

const repayment = { ...expense('back', 'Friend One', 0), credit: 100, amount: 100 };
const loan = expense('loan', 'Friend One', 300);
const nearest = expense('dinner', 'Example Bistro', 100);

function renderPicker(owed: string[]) {
  render(
    <LinkCandidatesPicker
      transaction={repayment}
      candidates={[loan, nearest]}
      owedIds={new Set(owed)}
      mode="reimbursement"
      saving={false}
      onPick={vi.fn()}
      onCancel={vi.fn()}
    />,
  );
}

describe('LinkCandidatesPicker', () => {
  it('puts what someone still owes under its own heading, before the nearest amounts', () => {
    renderPicker([loan.id]);

    const picker = screen.getByTestId('transfer-candidates');
    const text = picker.textContent ?? '';
    expect(screen.getByTestId('owed-candidates').textContent).toBe('Someone still owes you for these');
    expect(screen.getByTestId('other-candidates').textContent).toBe('Nearest in amount');
    expect(text.indexOf('Someone still owes')).toBeLessThan(text.indexOf('Friend One'));
    expect(text.indexOf('Friend One')).toBeLessThan(text.indexOf('Nearest in amount'));
    expect(text.indexOf('Nearest in amount')).toBeLessThan(text.indexOf('Example Bistro'));
    expect(within(picker).getAllByRole('button')).toHaveLength(3);
  });

  it('keeps a plain list when nothing is owed', () => {
    renderPicker([]);

    expect(screen.queryByTestId('owed-candidates')).toBeNull();
    expect(screen.queryByTestId('other-candidates')).toBeNull();
  });
});

describe('LinkCandidatesPicker fee', () => {
  const sent = { ...expense('sent', 'Example Bank - Transfer', 500) };
  const received = (amount: number, currency = 'EUR'): Transaction => ({
    ...expense('got', 'Example Bank - Transfer', 0),
    credit: amount,
    amount,
    currency,
    transactionType: 'income',
  });

  const show = (candidate: Transaction, onPickWithFee = vi.fn()) => {
    render(
      <LinkCandidatesPicker
        transaction={sent}
        candidates={[candidate]}
        owedIds={new Set()}
        mode="transfer"
        saving={false}
        onPick={vi.fn()}
        onPickWithFee={onPickWithFee}
        onCancel={vi.fn()}
      />,
    );
    return onPickWithFee;
  };

  it('offers to book what a transfer lost on the way as a fee, and links with it', () => {
    const link = show(received(497.5));

    fireEvent.click(screen.getByText(/difference as a fee/));

    expect(link).toHaveBeenCalledWith(expect.objectContaining({ id: 'got' }));
    expect(screen.getByText(/2\.50/)).toBeTruthy();
  });

  it('offers no fee for equal amounts, a large gap, or another currency', () => {
    for (const candidate of [received(500), received(300), received(497.5, 'USD')]) {
      const { unmount } = render(
        <LinkCandidatesPicker
          transaction={sent}
          candidates={[candidate]}
          owedIds={new Set()}
          mode="transfer"
          saving={false}
          onPick={vi.fn()}
          onPickWithFee={vi.fn()}
          onCancel={vi.fn()}
        />,
      );
      expect(screen.queryByText(/difference as a fee/)).toBeNull();
      unmount();
    }
  });
});
