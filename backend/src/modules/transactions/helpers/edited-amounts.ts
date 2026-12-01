import { roundToCurrency } from '../../../common/utils/money.util';
import type { Transaction } from '../../../entities/transaction.entity';

const AMOUNT_KEYS = ['debit', 'credit', 'amount'] as const;

/**
 * An amount an edit wrote, in the row's own minor units: a EUR row never
 * stores 12.3456 now that its columns keep four decimals, a KWD row keeps its
 * fils (#1139). A new currency re-rounds every amount (KWD 12.345 → EUR
 * 12.35); otherwise fields the edit left alone stay exactly as stored.
 */
export function roundEditedAmounts(
  row: Pick<Transaction, 'currency' | (typeof AMOUNT_KEYS)[number]>,
  edited: Partial<Record<(typeof AMOUNT_KEYS)[number] | 'currency', unknown>>,
): void {
  for (const key of AMOUNT_KEYS) {
    const value = row[key];
    const touched = edited[key] !== undefined || edited.currency !== undefined;
    if (touched && value !== null && value !== undefined) {
      row[key] = roundToCurrency(Number(value), row.currency);
    }
  }
}
