import { describe, expect, it } from 'vitest';
import { signedRowAmount } from './row-amount';

describe('signedRowAmount', () => {
  it('keeps the fils of a three-decimal currency and signs money out', () => {
    expect(signedRowAmount('out', 12.345, 'KWD')).toBe(-12.345);
    expect(signedRowAmount('in', 2000.125, 'TND')).toBe(2000.125);
  });

  it('cuts a USD amount to cents and a JPY amount to whole yen, as before', () => {
    expect(signedRowAmount('out', 0.1 + 0.2, 'USD')).toBe(-0.3);
    expect(signedRowAmount('in', 12.34, 'USD')).toBe(12.34);
    expect(signedRowAmount('in', 1500.55, 'JPY')).toBe(1500.55);
  });

  it('keeps three decimals while the currency is unknown, for the server to judge', () => {
    expect(signedRowAmount('out', 12.345)).toBe(-12.345);
  });
});
