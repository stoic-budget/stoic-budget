// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ReimbursesLine } from './ReimbursesLine';
import type { Transaction } from './types';

const PAYEE = 'Friend One';

function repayment(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 'back',
    transactionDate: '2026-12-12',
    counterpartyName: PAYEE,
    paymentPurpose: 'Paid back',
    debit: 0,
    credit: 15,
    amount: 15,
    transactionType: 'income',
    reimbursementOfId: 'dinner',
    reimbursementOf: {
      id: 'dinner',
      transactionDate: '2026-12-10',
      counterpartyName: 'Example Bistro',
      hidden: false,
    },
    ...overrides,
  };
}

describe('ReimbursesLine', () => {
  it('names the expense by its date and payee, and a part paid back as partial', () => {
    render(<ReimbursesLine transaction={repayment()} />);

    const line = screen.getByTestId('reimburses');
    expect(line.textContent).toContain('Example Bistro');
    expect(line.textContent).toContain('Partial');
  });

  it('says "Private" for an expense the viewer cannot read', () => {
    render(
      <ReimbursesLine
        transaction={repayment({
          transferPairId: 'pair',
          reimbursementOf: { id: 'dinner', transactionDate: null, counterpartyName: null, hidden: true },
        })}
      />,
    );

    const line = screen.getByTestId('reimburses');
    expect(line.textContent).toContain('Private');
    expect(line.textContent).not.toContain('Partial');
  });

  it('shows nothing on a row that pays back no expense', () => {
    render(<ReimbursesLine transaction={repayment({ reimbursementOf: null })} />);

    expect(screen.queryByTestId('reimburses')).toBeNull();
  });
});
