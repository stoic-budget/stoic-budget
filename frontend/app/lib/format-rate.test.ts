import { describe, expect, it } from 'vitest';
import { formatStoredRate } from './format-money';

describe('a stored exchange rate', () => {
  it.each([
    ['3.6725', '3.6725'],
    ['0.0013', '0.0013'],
    ['450', '450.00'],
  ])('shows %s in full', (rate, shown) => {
    expect(formatStoredRate(rate, 'en')).toBe(shown);
  });
});
