import { roundToCurrency } from '../../../common/utils/money.util';
import type { Transaction } from '../../../entities/transaction.entity';

const AMOUNT_KEYS = ['debit', 'credit', 'amount'] as const;

/**
 * An amount an edit wrote, in the row's own minor units: a EUR row never
 * stores 12.3456 now that its columns keep four decimals, a KWD row keeps its
 * fils (#1139). Fields the edit left alone stay exactly as stored.
 */
export function roundEditedAmounts(
  row: Pick<Transaction, 'currency' | (typeof AMOUNT_KEYS)[number]>,
  edited: Partial<Record<(typeof AMOUNT_KEYS)[number], unknown>>,
): void {
  for (const key of AMOUNT_KEYS) {
    const value = row[key];
    if (edited[key] !== undefined && value !== null && value !== undefined) {
      row[key] = roundToCurrency(Number(value), row.currency);
    }
  }
}
