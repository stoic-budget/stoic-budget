import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../transactions/types';
import { OwedToMeSection } from './OwedToMeSection';

const save = { mutate: vi.fn(), isPending: false };
const remove = { mutate: vi.fn(), isPending: false };
const writeOff = { mutate: vi.fn(), isPending: false };
let owed: unknown = null;

vi.mock('./useOwedToMe', () => ({ useRowOwed: () => ({ owed, save, remove, writeOff }) }));
vi.mock('@/app/i18n', () => ({
  useLocale: () => ({ locale: 'en' }),
  useIntlayer: () =>
    new Proxy({}, { get: (_target, key) => ({ value: String(key), toString: () => String(key) }) }),
}));

const expense = (over: Partial<Transaction> = {}) =>
  ({
    id: 'tx-1',
    transactionType: 'expense',
    debit: 100,
    currency: 'EUR',
    transferPairId: null,
    ...over,
  }) as Transaction;

describe('OwedToMeSection', () => {
  beforeEach(() => {
    owed = null;
    vi.clearAllMocks();
  });

  it('offers nothing on income, on a paired row or in a read-only drawer', () => {
    const { container, rerender } = render(
      <OwedToMeSection transaction={expense({ transactionType: 'income' })} enabled />,
    );
    expect(container).toBeEmptyDOMElement();
    rerender(<OwedToMeSection transaction={expense({ transferPairId: 'pair-1' })} enabled />);
    expect(container).toBeEmptyDOMElement();
    rerender(<OwedToMeSection transaction={expense()} enabled={false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('saves who owes and how much, starting from what the expense cost', () => {
    render(<OwedToMeSection transaction={expense()} enabled />);
    fireEvent.click(screen.getByText('action'));
    const who = screen.getByLabelText('who');
    const howMuch = screen.getByLabelText('howMuch');
    expect((howMuch as HTMLInputElement).value).toBe('100');
    fireEvent.change(who, { target: { value: ' Guest One ' } });
    fireEvent.change(howMuch, { target: { value: '40' } });
    fireEvent.click(screen.getByText('save'));
    expect(save.mutate).toHaveBeenCalledWith(
      { person: 'Guest One', amount: 40 },
      expect.any(Object),
    );
  });

  it('reads a decimal comma in how much is owed (#1816)', () => {
    render(<OwedToMeSection transaction={expense()} enabled />);
    fireEvent.click(screen.getByText('action'));
    fireEvent.change(screen.getByLabelText('who'), { target: { value: 'Guest One' } });
    fireEvent.change(screen.getByLabelText('howMuch'), { target: { value: '40,50' } });
    fireEvent.click(screen.getByText('save'));
    expect(save.mutate).toHaveBeenCalledWith(
      { person: 'Guest One', amount: 40.5 },
      expect.any(Object),
    );
  });

  it('shows what is still open, and writes off only an old debt', () => {
    owed = {
      person: 'Guest One',
      amount: 40,
      open: 15,
      writtenOff: false,
      canWriteOff: false,
    };
    const { rerender } = render(<OwedToMeSection transaction={expense()} enabled />);
    expect(screen.getByText(/owes/)).toBeTruthy();
    expect(screen.queryByText('writeOff')).toBeNull();
    owed = { ...(owed as object), canWriteOff: true };
    rerender(<OwedToMeSection transaction={expense()} enabled />);
    fireEvent.click(screen.getByText('writeOff'));
    expect(writeOff.mutate).toHaveBeenCalled();
    fireEvent.click(screen.getByText('remove'));
    expect(remove.mutate).toHaveBeenCalled();
  });
});
