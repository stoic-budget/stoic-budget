import { describe, expect, it } from 'vitest';
import { heldAmount, type OwedRow, toOwedItem } from '../../../../src/modules/owed-to-me/owed-items';

/** €30 owed on a €60 dinner at Example Cafe, nothing paid back yet. */
const owedOnDinner: OwedRow = {
  transaction_id: '00000000-0000-4000-8000-000000000001',
  person_name: 'Member Two',
  amount: '30.00',
  written_off_at: null,
  transaction_date: '2026-12-01',
  counterparty_name: 'Example Cafe',
  currency: 'EUR',
  debit: '60.00',
  transaction_type: 'expense',
  repaid: '0',
};
const now = new Date('2026-12-10T12:00:00Z');

describe('owed items held to what the expense costs now (#1810)', () => {
  it('keeps the amount asked while the expense costs more', () => {
    expect(toOwedItem(owedOnDinner, now)).toMatchObject({ amount: 30, open: 30 });
  });

  it('holds the amount to the cost once the expense is lowered below it', () => {
    const lowered = { ...owedOnDinner, debit: '20.00' };
    expect(toOwedItem(lowered, now)).toMatchObject({ amount: 20, open: 20 });
  });

  it('is settled by a repayment of the new cost, with nothing left open', () => {
    const repaid = { ...owedOnDinner, debit: '20.00', repaid: '20' };
    expect(toOwedItem(repaid, now)).toMatchObject({ amount: 20, open: 0, canWriteOff: false });
  });

  it('gives the amount asked back when the cost goes up again', () => {
    expect(heldAmount({ ...owedOnDinner, debit: '20.00' })).toBe(20);
    expect(heldAmount({ ...owedOnDinner, debit: '75.00' })).toBe(30);
  });

  it('reads the cost in the currency\'s own cents, whatever decimals a writer stored', () => {
    expect(heldAmount({ ...owedOnDinner, debit: '20.1234' })).toBe(20.12);
  });

  it('holds nothing on a free expense or a row that is no longer an expense', () => {
    expect(heldAmount({ ...owedOnDinner, debit: '0' })).toBe(0);
    expect(heldAmount({ ...owedOnDinner, debit: null })).toBe(0);
    expect(heldAmount({ ...owedOnDinner, transaction_type: 'income', debit: null })).toBe(0);
    // A row turned into income keeps its old debit: still nothing is owed on it.
    expect(heldAmount({ ...owedOnDinner, transaction_type: 'income', debit: '60.00' })).toBe(0);
  });
});
