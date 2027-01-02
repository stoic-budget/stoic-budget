/** A figure and its currency code. */
export interface Money {
  amount: number;
  currency: string;
}

/**
 * How a bank row's amount differs from the receipt's total, so the picker can
 * say it in words: the receipt names no currency (nothing to compare against),
 * another currency (the bank converted it; the two figures are not
 * comparable), more (a tip or a fee) or less, or not at all.
 */
export type RowDifference =
  | { kind: 'none' }
  | { kind: 'noCurrency' }
  | { kind: 'currency' }
  | { kind: 'more' | 'less'; amount: number };

const code = (value: string): string => value.trim().toUpperCase();
const cents = (value: number): number => Math.round(Math.abs(value) * 100);

/** `receipt.currency` empty: the receipt names none. */
export function receiptRowDifference(receipt: Money, row: Money): RowDifference {
  if (!code(receipt.currency)) return { kind: 'noCurrency' };
  if (code(receipt.currency) !== code(row.currency)) return { kind: 'currency' };
  const gap = cents(row.amount) - cents(receipt.amount);
  if (gap === 0) return { kind: 'none' };
  return { kind: gap > 0 ? 'more' : 'less', amount: Math.abs(gap) / 100 };
}
