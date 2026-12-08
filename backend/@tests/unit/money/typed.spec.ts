import { describe, expect, it } from 'vitest';
import { parseTypedAmount } from '../../../src/contracts/money/typed';

describe('parseTypedAmount: one reading of what a person typed', () => {
  it.each([
    ['12', 12],
    ['12.5', 12.5],
    ['12,5', 12.5],
    ['1,234.56', 1234.56],
    ['1.234,56', 1234.56],
    ['1 234,5', 1234.5],
    ['0,05', 0.05],
  ])('%s is %s', (text, value) => {
    expect(parseTypedAmount(text)).toBe(value);
  });

  it.each(['', ' ', 'abc', '1e3', '-5', '5,000', '5.000', '1.2.3', '1,23,456.7'])(
    '%j is refused rather than guessed',
    text => {
      expect(parseTypedAmount(text)).toBeNull();
    },
  );

  it('reads three digits after a mark as decimals where the currency has three', () => {
    expect(parseTypedAmount('5,125', 3)).toBe(5.125);
  });
});
