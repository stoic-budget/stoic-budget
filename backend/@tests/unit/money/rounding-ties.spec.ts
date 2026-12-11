import fc from 'fast-check';
import {
  roundHalfAwayFromZero,
  roundToCurrency,
  roundToDecimals,
  roundToScale,
  toMinor,
} from '../../../src/contracts/money/minor';
import { distributeEvenAmounts } from '../../../src/contracts/money/split';

describe('money core: one rounding', () => {
  it('rounds -0.005 to the cent away from zero, not to -0', () => {
    expect(roundToScale(-0.005, 'EUR')).toBe(-0.01);
  });

  it.each([
    [1.005, 'EUR', 1.01],
    [-1.005, 'EUR', -1.01],
    [-1.125, 'EUR', -1.13],
    [2.675, undefined, 2.68],
    [1.0005, 'KWD', 1.001],
    [-1.0005, 'KWD', -1.001],
  ])('rounds the tie %s %s half away from zero to %s', (value, currency, expected) => {
    expect(roundToScale(value, currency)).toBe(expected);
    expect(roundToCurrency(value, currency)).toBe(expected);
  });

  it('never returns negative zero', () => {
    for (const value of [-0.004, -0, -0.0004, -1e-9]) {
      expect(Object.is(roundToScale(value, 'EUR'), 0)).toBe(true);
      expect(Object.is(roundToCurrency(value, 'EUR'), 0)).toBe(true);
      expect(Object.is(roundToDecimals(value, 2), 0)).toBe(true);
      expect(Object.is(roundHalfAwayFromZero(value), 0)).toBe(true);
      expect(Object.is(toMinor(value, 'EUR'), 0)).toBe(true);
    }
  });

  it('agrees with roundToCurrency wherever the scale is the currency decimals, mirrors a refund, and is never -0', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.double({ min: -1e9, max: 1e9, noNaN: true }),
          fc
            .tuple(fc.integer({ min: -10_000_000, max: 10_000_000 }), fc.constantFrom(100, 1000))
            .map(([whole, scale]) => (whole * 10 + 5) / (scale * 10)),
        ),
        fc.constantFrom('EUR', 'USD', 'KWD', 'BHD'),
        (value, currency) => {
          const scaled = roundToScale(value, currency);
          expect(scaled).toBe(roundToCurrency(value, currency));
          expect(Object.is(scaled, -0)).toBe(false);
          expect(roundToScale(-value, currency)).toBe(scaled === 0 ? 0 : -scaled);
        },
      ),
      { numRuns: 2000 },
    );
  });

  it('keeps a yen at two decimals in roundToScale (the stored scale), whole in roundToCurrency', () => {
    expect(roundToScale(1234.565, 'JPY')).toBe(1234.57);
    expect(roundToCurrency(-0.5, 'JPY')).toBe(-1);
  });

  it('shares an even split out in the same rounding', () => {
    expect(distributeEvenAmounts(10, 3)).toEqual(['3.33', '3.33', '3.34']);
  });
});
