import { roundPrice } from '@/modules/crypto/crypto-holding-gain';

describe('the price of a token worth a tiny fraction of a cent', () => {
  it.each([
    [0.0000035, 0.0000035],
    [0.00001234, 0.00001234],
    [0.000000012345, 0.000000012345],
    // Controls: six decimals as before.
    [0.9991, 0.9991],
    [0.0012345678, 0.001235],
    [1.23456789, 1.234568],
    [0, 0],
  ])('keeps %s as %s', (price, kept) => {
    expect(roundPrice(price)).toBe(kept);
  });
});
