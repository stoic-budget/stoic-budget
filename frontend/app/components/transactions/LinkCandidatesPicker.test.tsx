// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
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
