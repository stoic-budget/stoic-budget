import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../editHelpers';
import { RowEditDialog, type RowEditLabels } from './RowEditDialog';

let workspaceCurrency = 'EUR';
vi.mock('@/app/contexts/WorkspaceContext', async importOriginal => ({
  ...(await importOriginal<typeof import('@/app/contexts/WorkspaceContext')>()),
  useWorkspace: () => ({ currentWorkspace: { id: 'workspace-1', currency: workspaceCurrency } }),
}));

const labels: RowEditLabels = {
  editRow: 'Edit row',
  addRow: 'Add a missing row',
  date: 'Date',
  counterparty: 'Counterparty',
  paymentPurpose: 'Payment purpose',
  amount: 'Amount',
  moneyOut: 'Money out',
  moneyIn: 'Money in',
  save: 'Save',
  cancel: 'Cancel',
};

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label, { selector: 'input' }), { target: { value } });

describe('RowEditDialog', () => {
  beforeEach(() => {
    workspaceCurrency = 'EUR';
  });

  it('adds a missing row as money out once date, payee and amount are given', async () => {
    const onSave = vi.fn(async () => true);
    const onClose = vi.fn();
    render(<RowEditDialog row={null} labels={labels} onClose={onClose} onSave={onSave} />);
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toHaveProperty('disabled', true);

    type('Date', '2026-09-08');
    type('Counterparty', 'ACME Cafe');
    type('Amount', '7,50');
    fireEvent.click(save);

    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave).toHaveBeenCalledWith({
      transactionDate: '2026-09-08',
      counterpartyName: 'ACME Cafe',
      paymentPurpose: '',
      amount: -7.5,
    });
  });

  it('opens a row with its own figures and keeps money in positive', async () => {
    const row = {
      id: 'row-1',
      transactionDate: '2026-09-20T00:00:00.000Z',
      counterpartyName: 'Member One',
      paymentPurpose: 'Salary',
      credit: 100,
      transactionType: 'income',
    } as Transaction;
    const onSave = vi.fn(async () => true);
    render(<RowEditDialog row={row} labels={labels} onClose={vi.fn()} onSave={onSave} />);
    type('Amount', '125');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        transactionDate: '2026-09-20',
        counterpartyName: 'Member One',
        paymentPurpose: 'Salary',
        amount: 125,
      }),
    );
  });

  it('saves a row with a stored figure of three decimals without retyping it', async () => {
    const row = {
      id: 'row-2',
      transactionDate: '2026-09-20T00:00:00.000Z',
      counterpartyName: 'ACME Cafe',
      paymentPurpose: '',
      debit: 1.005,
      transactionType: 'expense',
    } as Transaction;
    const onSave = vi.fn(async () => true);
    render(<RowEditDialog row={row} currency="EUR" labels={labels} onClose={vi.fn()} onSave={onSave} />);
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toHaveProperty('disabled', false);
    fireEvent.click(save);
    await vi.waitFor(() => expect(onSave).toHaveBeenCalled());
  });

  it('refuses a typed figure that could mean two things, and marks the field', () => {
    render(<RowEditDialog row={null} currency="EUR" labels={labels} onClose={vi.fn()} onSave={vi.fn()} />);
    type('Date', '2026-09-08');
    type('Counterparty', 'ACME Cafe');
    type('Amount', '5,000');
    expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true);
    expect(screen.getByLabelText('Amount', { selector: 'input' }).getAttribute('aria-invalid')).toBe('true');
  });

  it.each([
    ['the statement currency', 'KWD', 'EUR'],
    ['the workspace currency when the statement has none', undefined, 'KWD'],
  ])('refuses 1,500 and 100,000 in a three-decimal currency: %s', (_name, currency, workspace) => {
    workspaceCurrency = workspace;
    render(<RowEditDialog row={null} currency={currency} labels={labels} onClose={vi.fn()} onSave={vi.fn()} />);
    type('Date', '2026-09-08');
    type('Counterparty', 'ACME Cafe');
    for (const typed of ['1,500', '100,000']) {
      type('Amount', typed);
      expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true);
    }
    type('Amount', '1.500');
    expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', false);
  });
});
