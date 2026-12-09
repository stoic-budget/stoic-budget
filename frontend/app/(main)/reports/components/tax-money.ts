import { minorUnitsOf } from '@/app/lib/currency';

/**
 * One money format for the whole page: "$0", "−$20.04" — the symbol first, a
 * typographic minus, cents only when there are any.
 */
export function taxMoney(value: number, currency: string, locale: string): string {
  const digits = minorUnitsOf(currency || 'USD');
  const whole = Math.round(value * 10 ** digits) % 10 ** digits === 0;
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency', // not money: the tax page's whole-or-cents style
      currency: currency || 'USD',
      minimumFractionDigits: whole ? 0 : digits,
      maximumFractionDigits: whole ? 0 : digits,
    })
      .format(value === 0 ? 0 : value)
      .replace('-', '−');
  } catch {
    return `${value.toFixed(whole ? 0 : digits)} ${currency}`;
  }
}
