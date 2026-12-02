import { describe, expect, it } from 'vitest';
import { formatAmount } from './transactionFormatters';

describe("formatAmount in the currency's minor units (#1139)", () => {
  // Intl puts a no-break space between a currency code and the figure.
  const plain = (text: string) => text.replace(/\s/g, ' ');

  it('writes KWD to the fils, JPY in whole yen and EUR in cents', () => {
    expect(plain(formatAmount(12.345, 'KWD', 'en'))).toBe('KWD 12.345');
    expect(plain(formatAmount(12.3, 'KWD', 'en'))).toBe('KWD 12.300');
    expect(formatAmount(1500, 'JPY', 'en')).toBe('¥1,500');
    expect(formatAmount(42.5, 'EUR', 'en')).toBe('€42.50');
  });
});
