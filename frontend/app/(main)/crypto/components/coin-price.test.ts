import { describe, expect, it } from 'vitest';
import { formatCoinPrice } from './coin-price';

describe('formatCoinPrice', () => {
  it('gives a sub-cent price its significant digits instead of $0.00 (#1714)', () => {
    expect(formatCoinPrice('ZZQ', 0.0000032, 'USD', 'en')).toBe('$0.0000032');
    expect(formatCoinPrice('ZZQ', 0.0123456, 'USD', 'en')).toBe('$0.01235');
    expect(formatCoinPrice('ZZQ', 0.5, 'USD', 'en')).toBe('$0.50');
  });

  it('keeps a price of one unit or more as money', () => {
    expect(formatCoinPrice('BNB', 612.4, 'USD', 'en')).toBe('$612.40');
  });

  it('keeps four decimals for a stablecoin and a dash for an unknown price', () => {
    expect(formatCoinPrice('usdc', 0.99912, 'USD', 'en')).toBe('$0.9991');
    expect(formatCoinPrice('ZZQ', null, 'USD', 'en')).toBe('—');
  });

  it('gives a stablecoin that lost its peg below a cent its significant digits', () => {
    expect(formatCoinPrice('USDT', 0.0000032, 'USD', 'en')).toBe('$0.0000032');
  });

  it('follows the currency and the locale', () => {
    // Intl puts a no-break space before the euro sign.
    expect(formatCoinPrice('ZZQ', 0.0000032, 'EUR', 'de').replace(/\s/gu, ' ')).toBe('0,0000032 €');
  });

  it('leaves a price of a unit or more to the caller\'s own money format', () => {
    const money = (value: number) => `€${value}`;
    expect(formatCoinPrice('ZZQ', 1000, 'EUR', 'en', money)).toBe('€1000');
    expect(formatCoinPrice('ZZQ', 0.5, 'EUR', 'en', money)).toBe('€0.50');
  });
});
