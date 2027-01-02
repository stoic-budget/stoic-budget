import { describe, expect, it } from 'vitest';
import { receiptRowDifference } from './receipt-row-difference';

const receipt = { amount: 30, currency: 'GBP' };

describe('receiptRowDifference', () => {
  it('names another currency and gives no figure: the two are not comparable', () => {
    expect(receiptRowDifference(receipt, { amount: 38.1, currency: 'usd' })).toEqual({
      kind: 'currency',
    });
  });

  it('gives a tip as the amount the bank row is over the receipt', () => {
    expect(receiptRowDifference(receipt, { amount: 36, currency: 'GBP' })).toEqual({
      kind: 'more',
      amount: 6,
    });
  });

  it('gives the amount a bank row is under the receipt', () => {
    expect(receiptRowDifference(receipt, { amount: 29.5, currency: 'GBP' })).toEqual({
      kind: 'less',
      amount: 0.5,
    });
  });

  it('says nothing for the same amount, whatever the sign or the float tail', () => {
    expect(receiptRowDifference(receipt, { amount: -30.000000001, currency: ' gbp' })).toEqual({
      kind: 'none',
    });
  });

  it('compares nothing when the receipt names no currency', () => {
    expect(receiptRowDifference({ amount: 30, currency: ' ' }, { amount: 30, currency: 'GBP' })).toEqual(
      { kind: 'noCurrency' },
    );
  });
});
