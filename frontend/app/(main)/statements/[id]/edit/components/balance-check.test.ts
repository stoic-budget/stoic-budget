import { describe, expect, it } from 'vitest';
import { checkClosingBalance } from './balance-check';

const check = (opening: number, expense: number, income: number, bank: number, currency?: string) =>
  checkClosingBalance({ opening, expense, income, bank, currency });

describe('the closing balance a statement should end on', () => {
  it('is kept to the fils for a dinar account and does not match when fils are off', () => {
    expect(check(100, 0.125, 0, 99.88, 'KWD')).toEqual({ closing: 99.875, matches: false });
    expect(check(100, 0.125, 0, 99.875, 'KWD')).toEqual({ closing: 99.875, matches: true });
  });

  it('reads a euro statement as before', () => {
    expect(check(100, 0.1, 0.2, 100.1, 'EUR')).toEqual({ closing: 100.1, matches: true });
    expect(check(100, 0, 0, 100.01, 'EUR')).toEqual({ closing: 100, matches: false });
    expect(check(100, 0.125, 0, 99.88)).toEqual({ closing: 99.88, matches: true });
  });

  it('has nothing to say without an opening or a bank figure', () => {
    expect(
      checkClosingBalance({ opening: null, expense: 1, income: 0, bank: 1, currency: 'EUR' }),
    ).toEqual({ closing: null, matches: false });
    expect(
      checkClosingBalance({ opening: 5, expense: 1, income: 0, bank: null, currency: 'EUR' }),
    ).toEqual({ closing: 4, matches: false });
  });
});
