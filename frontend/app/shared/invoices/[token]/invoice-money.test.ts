import { describe, expect, it } from 'vitest';
import { money } from './InvoiceLineRows';

describe('the public invoice amount', () => {
  it('prints the currency’s own digits', () => {
    expect(money('12.5', 'EUR')).toBe('12.50 EUR');
    expect(money('12.345', 'KWD')).toBe('12.345 KWD');
    expect(money('1500', 'JPY')).toBe('1500 JPY');
  });
});
