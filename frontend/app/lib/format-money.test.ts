// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { FALLBACK_CURRENCY } from './currency';
import { formatMoney } from './format-money';
import { formatWholeNumber } from './user-format-store';

const amount = 1234.56;
const storeUser = (user: Record<string, unknown>) =>
  window.localStorage.setItem('user', JSON.stringify({ locale: 'en', ...user }));

describe('formatMoney rounding preference', () => {
  afterEach(() => {
    window.localStorage.clear();
  });

  it('keeps whole units by default', () => {
    expect(formatMoney(amount, 'EUR', 'en', { fractionDigits: 0 })).toBe('€1,235');
    storeUser({ roundAmounts: true });
    expect(formatMoney(amount, 'EUR', 'en', { fractionDigits: 0 })).toBe('€1,235');
  });

  it('shows cents when rounding is turned off', () => {
    storeUser({ roundAmounts: false });

    expect(formatMoney(amount, 'EUR', 'en', { fractionDigits: 0 })).toBe('€1,234.56');
    expect(formatMoney(amount, 'EUR', 'en')).toBe('€1,234.56');
  });

  it('leaves a finer precision and compact axis labels alone', () => {
    storeUser({ roundAmounts: false });

    expect(formatMoney(0.12345, 'EUR', 'en', { fractionDigits: 4 })).toBe('€0.1235');
    expect(formatMoney(amount, 'EUR', 'en', { notation: 'compact' })).toBe('€1.2K');
  });

  it('applies to plain whole-units numbers too', () => {
    expect(formatWholeNumber(amount)).toBe('1,235');
    storeUser({ roundAmounts: false });
    expect(formatWholeNumber(amount)).toBe('1,234.56');
  });
});

describe("formatMoney in the currency's minor units (#1139)", () => {
  // Intl puts a no-break space between a currency code and the figure.
  const plain = (text: string) => text.replace(/\s/g, ' ');
  afterEach(() => {
    window.localStorage.clear();
  });

  it('writes KWD to the fils, JPY in whole yen and EUR or USD in cents', () => {
    expect(plain(formatMoney(-12.345, 'KWD', 'en'))).toBe('-KWD 12.345');
    expect(formatMoney(1500, 'JPY', 'en')).toBe('¥1,500');
    expect(formatMoney(amount, 'EUR', 'en')).toBe('€1,234.56');
    expect(formatMoney(amount, 'USD', 'en')).toBe('$1,234.56');
  });

  it('shows the fils once rounding is turned off', () => {
    storeUser({ roundAmounts: false });

    expect(plain(formatMoney(12.345, 'KWD', 'en', { fractionDigits: 0 }))).toBe('KWD 12.345');
    expect(formatMoney(1500, 'JPY', 'en', { fractionDigits: 0 })).toBe('¥1,500');
  });
});

describe('formatMoney with a code that is not a currency', () => {
  it('prints the figure and the code, not another currency’s symbol; an empty code is the fallback', () => {
    expect(formatMoney(7, 'usdt', 'en')).toBe('7.00 USDT');
    expect(formatMoney(7, '', 'en')).toBe(formatMoney(7, FALLBACK_CURRENCY, 'en'));
    expect(formatMoney(1500000, 'USDT', 'en', { notation: 'compact' })).toBe('1.5M USDT');
    expect(formatMoney(1500, 'USDT', 'en', { fractionDigits: 0 })).toBe('1,500 USDT');
    expect(formatMoney(0.00001234, 'USDT', 'en')).toBe('0.00001234 USDT');
  });
});
