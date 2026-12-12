import { describe, expect, it } from 'vitest';
import { minorUnitsOf, rowCurrency } from './currency';

describe('minorUnitsOf', () => {
  it('knows each currency’s own digits', () => {
    expect(minorUnitsOf('EUR')).toBe(2);
    expect(minorUnitsOf('JPY')).toBe(0);
    expect(minorUnitsOf('KWD')).toBe(3);
  });
});

describe('rowCurrency', () => {
  it('keeps a row’s own code, even one that is not a currency; only an empty one is the workspace’s', () => {
    expect(rowCurrency('eur', 'KZT')).toBe('EUR');
    expect(rowCurrency('usdt', 'KZT')).toBe('USDT');
    expect(rowCurrency('  ', 'KZT')).toBe('KZT');
    expect(rowCurrency(null, 'KZT')).toBe('KZT');
  });
});
