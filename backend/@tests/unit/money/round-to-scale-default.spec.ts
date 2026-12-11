import fc from 'fast-check';
import { roundToScale } from '../../../src/contracts/money/minor';

/**
 * A5 replaced every local `Math.round(x * 100) / 100` with `roundToScale(x)`. They are the same
 * number for any value that is not a tie or a float tail, and `roundToScale` now rounds those
 * like `roundToCurrency` does (half away from zero, tail dropped) and never returns `-0`:
 * the old numbers there were the `Math.round` artefacts (1.005 is 1, -1.125 is -1.12, -1e-9 is -0).
 */
const oldInline = (value: number) => Math.round(value * 100) / 100;
const awayFromATie = (value: number) => {
  const hundredths = Math.abs(value * 100);
  return Math.abs((hundredths % 1) - 0.5) > 1e-6;
};

describe('roundToScale without a currency is the old inline rounding, except at a tie', () => {
  it('gives the same number for any double away from a tie, zero normalised', () => {
    fc.assert(
      fc.property(
        fc.double({ noNaN: true, min: -1e9, max: 1e9 }).filter(awayFromATie),
        value => {
          expect(roundToScale(value)).toBe(oldInline(value) + 0);
        },
      ),
      { numRuns: 5000 },
    );
  });

  it.each([0, 0.125, 2.675, 1e-9, 123456789.125])('gives the same number for %s', value => {
    expect(Object.is(roundToScale(value), oldInline(value))).toBe(true);
  });

  it.each([
    [-0, 0],
    [-1e-9, 0],
    [1.005, 1.01],
    [-1.005, -1.01],
    [-0.125, -0.13],
    [-1.125, -1.13],
  ])('gives %s as %s, where Math.round was off by a tie or by the sign of zero', (value, expected) => {
    expect(Object.is(roundToScale(value), expected)).toBe(true);
  });

  it('is not fooled by a currency of two decimals either', () => {
    fc.assert(
      fc.property(fc.double({ noNaN: true, min: -1e9, max: 1e9 }), value => {
        expect(Object.is(roundToScale(value, 'EUR'), roundToScale(value))).toBe(true);
      }),
    );
  });
});
