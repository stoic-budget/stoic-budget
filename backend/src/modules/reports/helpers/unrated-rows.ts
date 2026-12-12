import { flowAmountOf } from '../../../common/utils/counted-transactions.util';
import type { Transaction } from '../../../entities/transaction.entity';
import { wasLeftOut } from '../../exchange-rates/day-converter';

/**
 * Call before `toWorkspaceCurrency`, which turns a row with no rate into 0: the answer tells, after
 * the conversion, which rows that happened to.
 */
export function watchLeftOut(rows: readonly Transaction[]) {
  const raw = new Map(rows.map(row => [row, flowAmountOf(row)]));
  return (missingRates: readonly string[], row: Transaction): boolean =>
    wasLeftOut(
      { missing: missingRates },
      { amount: raw.get(row) ?? 0, currency: row.currency },
      Number(row.amount),
    );
}
