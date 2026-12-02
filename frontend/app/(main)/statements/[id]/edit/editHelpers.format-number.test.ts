import { describe, expect, it } from 'vitest';
import { formatNumber } from './editHelpers';

describe('formatNumber (#1139)', () => {
  it.each([
    ['TND', '1,234.567'],
    ['KWD', '1,234.567'],
    ['BHD', '1,234.567'],
    ['EUR', '1,234.57'],
    ['USD', '1,234.57'],
    ['JPY', '1,235'],
    [undefined, '1,234.57'],
    [null, '1,234.57'],
    ['XYZ', '1,234.57'],
  ])('shows 1234.5671 in %s as %s', (currency, shown) => {
    expect(formatNumber(1234.5671, 'en', currency)).toBe(shown);
  });

  it('pads to the currency digits, so 1.5 TND reads 1.500 as the question says', () => {
    expect(formatNumber(1.5, 'en', 'TND')).toBe('1.500');
    expect(formatNumber(1.5, 'en', 'EUR')).toBe('1.50');
  });

  it('writes the decimal comma of a locale that has one', () => {
    expect(formatNumber(12.345, 'de', 'TND')).toBe('12,345');
    expect(formatNumber(12.5, 'de', 'EUR')).toBe('12,50');
  });

  it('says a missing figure with a dash', () => {
    expect(formatNumber(null, 'en', 'TND')).toBe('—');
  });
});
