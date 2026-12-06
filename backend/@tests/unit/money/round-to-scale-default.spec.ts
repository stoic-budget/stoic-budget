import fc from 'fast-check';
import { roundToScale } from '../../../src/contracts/money/minor';

/**
 * A5 replaced every local `Math.round(x * 100) / 100` with `roundToScale(x)`. They must be the
 * same number, `-0` included, for any value the code can hold.
 */
describe('roundToScale without a currency is the old inline rounding', () => {
  it('gives the same number for any double', () => {
    fc.assert(
      fc.property(fc.double({ noNaN: true, min: -1e12, max: 1e12 }), value => {
        expect(Object.is(roundToScale(value), Math.round(value * 100) / 100)).toBe(true);
      }),
      { numRuns: 5000 },
    );
  });

  it.each([0, -0, 1.005, -1.005, 0.125, -0.125, 2.675, 1e-9, -1e-9, 123456789.125])(
    'gives the same number for %s',
    value => {
      expect(Object.is(roundToScale(value), Math.round(value * 100) / 100)).toBe(true);
    },
  );

  it('is not fooled by a currency of two decimals either', () => {
    fc.assert(
      fc.property(fc.double({ noNaN: true, min: -1e9, max: 1e9 }), value => {
        expect(Object.is(roundToScale(value, 'EUR'), roundToScale(value))).toBe(true);
      }),
    );
  });
});
