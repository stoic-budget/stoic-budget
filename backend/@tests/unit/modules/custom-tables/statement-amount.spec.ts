import { amountSkipReason, parsePositiveAmount } from '../../../../src/modules/custom-tables/helpers/statement-conversion';

describe('parsePositiveAmount', () => {
  it('rounds half up to the cent, as the money core does', () => {
    // toFixed(2) printed 0.015 as "0.01": the binary float sits just below the half.
    expect(parsePositiveAmount('0.015')).toBe(0.02);
    expect(parsePositiveAmount(0.045)).toBe(0.05);
  });

  it('reads a comma decimal and drops a currency sign', () => {
    expect(parsePositiveAmount('€ 1 234,50')).toBe(1234.5);
  });

  it('keeps the fils of a three-decimal currency, and EUR to the cent (#2164)', () => {
    expect(parsePositiveAmount('1.005', 'KWD')).toBe(1.005);
    expect(parsePositiveAmount(0.004, 'BHD')).toBe(0.004);
    expect(parsePositiveAmount('1.006', 'EUR')).toBe(1.01);
    expect(amountSkipReason('-0.006', 'KWD')).toBe(
      'amount -0.006 is negative; every row is sent as an expense, enter it without a minus',
    );
  });

  it('keeps no amount that is zero, negative or not a number', () => {
    expect(parsePositiveAmount('0')).toBeNull();
    expect(parsePositiveAmount('-3')).toBeNull();
    expect(parsePositiveAmount('abc')).toBeNull();
    expect(parsePositiveAmount(null)).toBeNull();
  });
});

describe('amountSkipReason', () => {
  it('says a negative amount is negative and that rows go in as expenses, not that it is invalid', () => {
    expect(amountSkipReason('-17.40')).toBe(
      'amount -17.4 is negative; every row is sent as an expense, enter it without a minus',
    );
    expect(amountSkipReason(-0.006)).toBe(
      'amount -0.01 is negative; every row is sent as an expense, enter it without a minus',
    );
  });

  it('gives a zero, or an amount that rounds to one, its own reason with no minus to remove', () => {
    for (const zero of ['0', '0.00', '-0', 0, '0.004', -0.004]) {
      expect(amountSkipReason(zero)).toBe('amount is 0; rows of 0 are not sent');
    }
  });

  it('calls text without a number invalid', () => {
    expect(amountSkipReason('ACME Store')).toBe('invalid amount');
    expect(amountSkipReason(null)).toBe('invalid amount');
  });
});
