import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../editHelpers';
import { RowEditDialog, type RowEditLabels } from './RowEditDialog';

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
    ['KWD', '5,000'],
    [undefined, '5,000'],
    [undefined, '1.500'],
  ])('refuses a lone group of three in %s, where it could be thousands or decimals (#1853)', (currency, typed) => {
    const onSave = vi.fn(async () => true);
    render(<RowEditDialog row={null} currency={currency} labels={labels} onClose={vi.fn()} onSave={onSave} />);
    type('Date', '2026-09-08');
    type('Counterparty', 'ACME Cafe');
    type('Amount', typed);
    expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true);
    expect(screen.getByLabelText('Amount', { selector: 'input' }).getAttribute('aria-invalid')).toBe('true');
  });

  it('still takes three decimals that can only be decimals when the currency is unknown (#1853)', async () => {
    const onSave = vi.fn(async () => true);
    render(<RowEditDialog row={null} labels={labels} onClose={vi.fn()} onSave={onSave} />);
    type('Date', '2026-09-08');
    type('Counterparty', 'ACME Cafe');
    type('Amount', '0,125');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ amount: -0.125 })));
  });
});
