import { parsePositiveAmount } from '../../../../src/modules/custom-tables/helpers/statement-conversion';

describe('parsePositiveAmount', () => {
  it('rounds half up to the cent, as the money core does', () => {
    // toFixed(2) printed 0.015 as "0.01": the binary float sits just below the half.
    expect(parsePositiveAmount('0.015')).toBe(0.02);
    expect(parsePositiveAmount(0.045)).toBe(0.05);
  });

  it('reads a comma decimal and drops a currency sign', () => {
    expect(parsePositiveAmount('€ 1 234,50')).toBe(1234.5);
  });

  it('keeps no amount that is zero, negative or not a number', () => {
    expect(parsePositiveAmount('0')).toBeNull();
    expect(parsePositiveAmount('-3')).toBeNull();
    expect(parsePositiveAmount('abc')).toBeNull();
    expect(parsePositiveAmount(null)).toBeNull();
  });
});
