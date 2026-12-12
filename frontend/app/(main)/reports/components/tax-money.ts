import { formatWholeOrCents } from '@/app/lib/format-money';

/**
 * One money format for the whole page: "$0", "−$20.04" — the symbol first, a
 * typographic minus, cents only when there are any.
 */
export function taxMoney(value: number, currency: string, locale: string): string {
  return formatWholeOrCents(value, currency, locale).replace('-', '−');
}
