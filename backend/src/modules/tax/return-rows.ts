import { Between, IsNull, Not, type Repository } from 'typeorm';
import { countedWhere } from '../../common/utils/counted-transactions.util';
import type { Transaction } from '../../entities/transaction.entity';

/**
 * The rows a period's return is built from: counted, with tax worked out,
 * dated in the period. A transfer between the user's own accounts is not a
 * taxable supply. The categories come along: they decide a row's VAT side;
 * so does the rate, which names each line of the return (#1127).
 * A row whose figure (`vatFiguresOf`) is zero adds nothing and is skipped.
 */
export function returnRows(
  transactions: Repository<Transaction>,
  workspaceId: string,
  periodStart: string,
  periodEnd: string,
): Promise<Transaction[]> {
  return transactions.find({
    where: countedWhere({
      workspaceId,
      transferPairId: IsNull(),
      transactionDate: Between(new Date(periodStart), new Date(periodEnd)),
      taxAmount: Not(IsNull()),
    }),
    relations: { category: true, privateCategory: true, taxRate: true },
    order: { transactionDate: 'ASC' },
  });
}
