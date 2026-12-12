import fc from 'fast-check';
import { decimalFromMinor, minorFromDecimal } from '../../../src/contracts/money/amount';
import { asDay, isDay } from '../../../src/contracts/money/day';

describe('money core: decimal text and minor units', () => {
  it.each([
    ['1.005', 2, 101],
    ['-1.005', 2, -101],
    ['-1.125', 2, -113],
    ['2.6749999', 2, 267],
    ['12.3450', 3, 12_345],
    ['1000', 2, 100_000],
    ['0.5', 0, 1],
    ['0.00', 2, 0],
    ['-0.00', 2, 0],
    ['-0.004', 2, 0],
  ])('reads %s at %i decimals as %i', (text, scale, minor) => {
    expect(Object.is(minorFromDecimal(text, scale), minor)).toBe(true);
  });

  it.each(['', ' 1', '1,5', '+1', '.5', '1.', '1e3', 'abc', '--1', 'NaN'])('refuses %j', text => {
    expect(() => minorFromDecimal(text, 2)).toThrow('Not a decimal number');
  });

  it('refuses an amount past exact integers', () => {
    expect(() => minorFromDecimal('99999999999999.9999', 4)).toThrow('too large');
  });

  it('writes what it reads back', () => {
    fc.assert(
      fc.property(fc.maxSafeInteger(), fc.integer({ min: 0, max: 4 }), (minor, scale) => {
        expect(minorFromDecimal(decimalFromMinor(minor, scale), scale)).toBe(minor || 0);
      }),
    );
  });

  it('rounds a refund as the mirror of its charge', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 1_000_000_000 }), units => {
        const text = decimalFromMinor(units, 3);
        expect(minorFromDecimal(`-${text}`, 2)).toBe(-minorFromDecimal(text, 2) || 0);
      }),
    );
  });
});

describe('money core: days', () => {
  it('takes only days the calendar has', () => {
    expect(isDay('2028-02-29')).toBe(true);
    for (const text of ['2026-02-29', '2026-02-30', '2026-13-01', '2026-1-1', '2026-01-01T00:00']) {
      expect(isDay(text)).toBe(false);
    }
    expect(() => asDay('2026-02-30')).toThrow('Not a calendar day');
  });
});
