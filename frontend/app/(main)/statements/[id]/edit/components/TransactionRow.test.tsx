// @vitest-environment jsdom
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { formatNumber, type Transaction } from '../editHelpers';
import { TransactionRow } from './TransactionRow';

let workspaceCurrency = 'USD';
vi.mock('@/app/contexts/WorkspaceContext', async importOriginal => ({
  ...(await importOriginal<typeof import('@/app/contexts/WorkspaceContext')>()),
  useWorkspace: () => ({ currentWorkspace: { id: 'workspace-1', currency: workspaceCurrency } }),
}));

const base: Transaction = {
  id: 'tx-1',
  transactionDate: '2026-01-28',
  counterpartyName: 'Example Bank',
  paymentPurpose: 'Monthly account fee',
  debit: 9.9,
  credit: 0,
  transactionType: 'expense',
  category: { id: 'c-1', name: 'Bank fees' },
};

const renderRow = (
  transaction: Transaction,
  onDelete = vi.fn(async () => undefined),
  onCategoryClick = vi.fn(),
  format: (value?: number | null, currency?: string | null) => string = value =>
    (value ?? 0).toFixed(2),
) =>
  render(
    <Table>
      <TableBody>
        <TransactionRow
          transaction={transaction}
          selectedRows={new Set()}
          locale="en"
          formatNumber={format}
          confirmDeleteLabel="Delete transaction?"
          deleteLabel="Delete"
          moreActionsLabel="More actions"
          cancelLabel="Cancel"
          noCategoryLabel="No category"
          assignCategoryLabel="Assign category"
          suggestedLabel="Suggested"
          onRowSelect={vi.fn()}
          onCategoryClick={onCategoryClick}
          onDelete={onDelete}
        />
      </TableBody>
    </Table>,
  );

describe('TransactionRow', () => {
  beforeEach(() => {
    workspaceCurrency = 'USD';
  });

  it('shows one signed amount: out with a minus, in with a plus', () => {
    const { unmount } = renderRow(base);
    expect(screen.getByText('−9.90')).toBeInTheDocument();
    unmount();

    renderRow({ ...base, debit: 0, credit: 25.2, transactionType: 'income' });
    expect(screen.getByText('+25.20')).toBeInTheDocument();
  });

  it("shows a row to its currency's own digits: 12.345 TND, 12.50 EUR (#1139)", () => {
    const real = (value?: number | null, currency?: string | null) => formatNumber(value, 'en', currency);
    const { unmount } = renderRow({ ...base, debit: 12.345, currency: 'TND' }, undefined, undefined, real);
    expect(screen.getByText('−12.345')).toBeInTheDocument();
    unmount();
    renderRow({ ...base, debit: 12.5, currency: 'EUR' }, undefined, undefined, real);
    expect(screen.getByText('−12.50')).toBeInTheDocument();
  });

  it('shows a row with no currency code in the workspace currency: 12.345 in a KWD workspace', () => {
    workspaceCurrency = 'KWD';
    const real = (value?: number | null, currency?: string | null) => formatNumber(value, 'en', currency);
    renderRow({ ...base, debit: 12.345, currency: '' }, undefined, undefined, real);
    expect(screen.getByText('−12.345')).toBeInTheDocument();
  });

  it('shows the category as text, and a missing one as a thing to do', () => {
    const { container, unmount } = renderRow(base);
    expect(screen.getByText('Bank fees')).toBeInTheDocument();
    expect(container.querySelector('.MuiChip-root')).toBeNull();
    unmount();

    renderRow({ ...base, category: undefined });
    expect(screen.getByText('No category')).toBeInTheDocument();
  });

  it('opens the category drawer from a click on the category, with no edit mode', () => {
    const onCategoryClick = vi.fn();
    renderRow({ ...base, category: undefined }, undefined, onCategoryClick);

    fireEvent.click(screen.getByRole('button', { name: 'No category' }));
    expect(onCategoryClick).toHaveBeenCalledWith(expect.objectContaining({ id: base.id }));
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('marks a suggested category until the row is confirmed', () => {
    const suggested: Transaction = { ...base, isVerified: false, categorySource: 'kind' };
    const { unmount } = renderRow(suggested);
    expect(screen.getByRole('button', { name: `Suggested: ${base.category?.name}` })).toBeTruthy();
    unmount();

    renderRow({ ...suggested, isVerified: true });
    expect(screen.queryByRole('button', { name: /^Suggested/ })).toBeNull();
    expect(screen.getByRole('button', { name: base.category?.name })).toBeTruthy();
  });

  it('keeps what the bank printed as text: no field to retype it', () => {
    renderRow(base);
    fireEvent.click(screen.getByText(base.counterpartyName));
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('deletes only from the menu, after a confirmation', () => {
    const onDelete = vi.fn(async () => undefined);
    renderRow(base, onDelete);

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.getByText('Delete transaction?')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' }).at(-1) as HTMLElement);
    expect(onDelete).toHaveBeenCalledWith('tx-1');
  });
});
