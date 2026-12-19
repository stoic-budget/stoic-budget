import type { Repository } from 'typeorm';
import { settlesBillSql } from '../../../common/utils/counted-transactions.util';
import type { Transaction } from '../../../entities/transaction.entity';

/**
 * A crypto row with whether it pays a bill or a receivable: such a row counts
 * as income or spending whatever the person ticked, and the drawer says why.
 * Asked by the same SQL the flows predicate uses, so the two cannot disagree.
 * Any other row is answered as it is.
 */
export async function withSettlesBill<T extends Transaction>(
  repository: Repository<Transaction>,
  row: T,
): Promise<T & { settlesBill?: boolean }> {
  if (!row.cryptoWalletId) {
    return row;
  }
  const [found] = await repository.query(`SELECT ${settlesBillSql('$1::uuid')} AS "settles"`, [
    row.id,
  ]);
  return Object.assign(row, { settlesBill: found?.settles === true });
}
