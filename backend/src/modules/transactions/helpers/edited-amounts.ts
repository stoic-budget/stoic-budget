import type { EntityManager, EntityMetadata } from 'typeorm';
import { withoutNullsOnRequired } from '../../../common/effect/without-nulls';
import { roundToCurrency } from '../../../common/utils/money.util';
import type { Transaction } from '../../../entities/transaction.entity';
import { rowCurrency } from './split-guards';

const AMOUNT_KEYS = ['debit', 'credit', 'amount'] as const;

/**
 * Writes an edit onto the row. Null clears a nullable column; on a required one
 * (currency) it can only mean "leave it", and saving it failed NOT NULL with a 500.
 */
export function assignEdit(metadata: EntityMetadata, row: object, edit: object): void {
  Object.assign(row, withoutNullsOnRequired(metadata, edit));
}

/**
 * An amount an edit wrote, in the row's own minor units: a EUR row never
 * stores 12.3456 now that its columns keep four decimals, a KWD row keeps its
 * fils (#1139). A new currency re-rounds every amount (KWD 12.345 → EUR
 * 12.35); otherwise fields the edit left alone stay exactly as stored.
 *
 * A foreign amount that is cleared takes its currency with it; one that is changed keeps the
 * currency it had (null stays unknown) unless the request names one.
 */
// not money: applies the core rounding to the edited fields
export async function roundEditedAmounts(
  manager: EntityManager,
  row: Pick<
    Transaction,
    'currency' | 'workspaceId' | 'amountForeignCurrency' | (typeof AMOUNT_KEYS)[number]
  >,
  edited: Partial<
    Record<
      (typeof AMOUNT_KEYS)[number] | 'currency' | 'amountForeign' | 'amountForeignCurrency',
      unknown
    >
  >,
): Promise<void> {
  if (edited.amountForeign === null && edited.amountForeignCurrency === undefined) {
    row.amountForeignCurrency = null;
  }
  // A row with no code of its own is in the workspace's currency, as the server counts it.
  const currency = await rowCurrency(manager, row);
  for (const key of AMOUNT_KEYS) {
    const value = row[key];
    const touched = edited[key] !== undefined || edited.currency !== undefined;
    if (touched && value !== null && value !== undefined) {
      row[key] = roundToCurrency(Number(value), currency);
    }
  }
}
