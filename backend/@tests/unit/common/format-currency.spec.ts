import { formatCurrency } from '../../../src/common/utils/format-money.util';

describe('formatCurrency', () => {
  it('prints the digits the currency has', () => {
    expect(formatCurrency(12.5, 'EUR', 'en')).toBe('€12.50');
    expect(formatCurrency(1500, 'JPY', 'en')).toBe('¥1,500');
    expect(formatCurrency(1.2345, 'KWD', 'en')).toContain('1.235');
  });

  it('drops the cents of a whole-unit text', () => {
    expect(formatCurrency(1234.56, 'EUR', 'en', { wholeUnits: true })).toBe('€1,235');
  });

  it('throws on a code it does not know, for the caller to word', () => {
    expect(() => formatCurrency(1, 'US', 'en')).toThrow();
  });
});
