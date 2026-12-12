import { formatMoney } from '@/app/lib/format-money';

/** An overview shows whole units; cents only where they are a real part of the figure. */
export const CENTS_BELOW = 100;

/** A goal's amount on its card: "€3,300", but "€12.50". */
export function formatGoalMoney(value: number, currency: string, locale: string): string {
  const whole = Number.isInteger(value) || Math.abs(value) >= CENTS_BELOW;
  return formatMoney(value, currency, locale, whole ? { fractionDigits: 0 } : {});
}
