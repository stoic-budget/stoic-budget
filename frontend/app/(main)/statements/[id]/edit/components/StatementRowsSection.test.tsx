import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../editHelpers';
import { StatementRowsSection } from './StatementRowsSection';

vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'statement-1' }) }));
vi.mock('../hooks/useRowFixes', () => ({ useRowFixes: () => ({}) }));
vi.mock('./SuggestionsHint', () => ({
  SuggestionsHint: () => null,
  useSuggestionsHint: () => ({ open: false, show: vi.fn(), close: vi.fn() }),
}));
vi.mock('./PayeeGroupsTable', () => ({ PayeeGroupsTable: () => null }));
vi.mock('./EditTransactionsTable', () => ({ EditTransactionsTable: () => null }));

const row = (id: string, extra: Partial<Transaction> = {}): Transaction => ({
  id,
  transactionDate: '2026-01-10',
  counterpartyName: 'Someone',
  paymentPurpose: 'Payment',
  transactionType: 'expense',
  debit: 10,
  ...extra,
});

describe('StatementRowsSection', () => {
  it('files the rest at once without the transfer, which needs no category', () => {
    const onPickRows = vi.fn();
    // Two shop rows without a payee or category, and the card repayment, a transfer.
    const rows = [row('a'), row('b'), row('repayment', { transferPairId: 'pair-1' })];
    render(
      <StatementRowsSection
        transactions={rows}
        selectedRows={new Set()}
        locale="en"
        formatNumber={value => String(value ?? '')}
        columns={{}}
        labels={{}}
        onSelectAll={vi.fn()}
        onRowSelect={vi.fn()}
        onCategoryClick={vi.fn()}
        onDelete={vi.fn()}
        onPickRows={onPickRows}
      />,
    );
    fireEvent.click(screen.getByRole('tab', { name: 'By payee' }));

    expect(screen.getByText(/2 rows still without a category/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'File them all at once' }));
    expect(onPickRows.mock.calls[0][0].map((picked: Transaction) => picked.id)).toEqual(['a', 'b']);
  });

  it("reads a row added to a statement with no rows in the statement's own currency (#1853)", () => {
    render(
      <StatementRowsSection
        transactions={[]}
        currency="KWD"
        selectedRows={new Set()}
        locale="en"
        formatNumber={value => String(value ?? '')}
        columns={{}}
        labels={{}}
        onSelectAll={vi.fn()}
        onRowSelect={vi.fn()}
        onCategoryClick={vi.fn()}
        onDelete={vi.fn()}
        onPickRows={vi.fn()}
        fixRows={vi.fn(async () => undefined)}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add a missing row' }));
    const type = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label, { selector: 'input' }), { target: { value } });
    type('Date', '2026-09-08');
    type('Counterparty', 'ACME Cafe');
    // In KWD "5.000" is five dinars; with no currency it would be refused as thousands or fils.
    type('Amount', '5.000');
    expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', false);
  });
});
