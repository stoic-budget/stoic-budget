import { minorUnitsOf } from '@/app/lib/currency';

type AmountItem = { amount?: number | null; transactionType?: string };

/**
 * A review row's amount as the row prints it: the figure with its sign, so money in
 * ("+2,200.00", green) and money out ("−158.00") do not look alike, and its currency code.
 * Only a bank row has a direction; a receipt shows the bare figure.
 */
export function reviewRowAmount(
  item: AmountItem,
  currency: string,
  locale: string,
): { figure: string; currency: string; color: string } | null {
  if (item.amount === null || item.amount === undefined) return null;
  const digits = minorUnitsOf(currency);
  const figure = new Intl.NumberFormat(locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Math.abs(item.amount));
  const income = item.transactionType === 'income';
  // Nothing to sign when the amount rounds to zero: not "−0.00".
  const moved = Math.abs(item.amount) >= 0.5 / 10 ** digits;
  const sign = !moved ? '' : income ? '+' : item.transactionType === 'expense' ? '−' : '';
  return {
    figure: sign + figure,
    currency,
    color: income ? 'var(--color-success-soft-text)' : 'var(--foreground)',
  };
}
