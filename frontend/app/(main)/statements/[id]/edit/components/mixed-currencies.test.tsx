// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { groupByPayee } from '../helpers/payee-groups';
import { PayeeGroupsTable } from './PayeeGroupsTable';
import { StatementSummaryCards } from './StatementSummaryCards';

vi.mock('./CategoryChip', () => ({ CategoryChip: () => null }));

const formatNumber = (n?: number | null) => String(n);
const row = (id: string, currency: string, debit: number) => ({
  id,
  currency,
  debit,
  transactionDate: '2026-01-10',
  counterpartyName: 'ACME Store',
  paymentPurpose: 'Payment',
  transactionType: 'expense' as const,
  payee: { id: 'payee-1', name: 'ACME Store' },
});

describe('a statement with rows in two currencies', () => {
  it('shows a payee’s total in each currency', () => {
    render(
      <PayeeGroupsTable
        groups={groupByPayee([row('1', 'EUR', 40), row('2', 'KZT', 5000)])}
        locale="en"
        formatNumber={formatNumber}
        labels={{
          payee: 'Payee',
          rows: 'Rows',
          amount: 'Amount',
          category: 'Category',
          mixed: 'Mixed',
          suggested: 'Suggested',
          noCategory: 'None',
          assignCategory: 'Assign',
        }}
        onPick={() => undefined}
      />,
    );

    expect(screen.getByText('−40 EUR')).toBeInTheDocument();
    expect(screen.getByText('−5000 KZT')).toBeInTheDocument();
    expect(screen.queryByText(/5040/)).toBeNull();
  });

  it('shows money in and out per currency and a dash for the closing balance', () => {
    render(
      <StatementSummaryCards
        opening={10}
        expense={[
          { currency: 'EUR', amount: 40 },
          { currency: 'KZT', amount: 5000 },
        ]}
        income={[
          { currency: 'EUR', amount: 7 },
          { currency: 'KZT', amount: 0 },
        ]}
        closing={null}
        bankClosing={null}
        closingMatches={false}
        currency="EUR"
        formatNumber={formatNumber}
        labels={{ notSpecified: { value: 'Not specified' } }}
      />,
    );

    expect(screen.getByText('40')).toBeInTheDocument();
    expect(screen.getByText('5000')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.queryByText('Not specified')).toBeNull();
  });
});
