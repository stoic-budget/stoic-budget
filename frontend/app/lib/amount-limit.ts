import { formatMoney } from '@/app/lib/format-money';

/**
 * The most an amount of a currency may be, as a person reads it (#1725): a whole limit without
 * decimals (€9,000,000,000,000), any other to its last minor unit (KWD 999,999,999,999.999).
 */
export function formatAmountLimit(max: number, currency: string, locale?: string): string {
  return formatMoney(max, currency, locale, {
    fractionDigits: Number.isInteger(max) ? 0 : undefined,
  });
}
