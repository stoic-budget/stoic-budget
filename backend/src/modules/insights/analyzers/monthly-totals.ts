import type { Repository } from 'typeorm';
import {
  flowAmountSql,
  flowsSql,
  incomeSideSql,
  netFlowAmountSql,
  spendingSideSql,
} from '../../../common/utils/counted-transactions.util';
import { type Transaction, TransactionType } from '../../../entities/transaction.entity';
import { DAY_SQL, type DayRow } from '../../exchange-rates/day-converter';

/** Income and spending of a workspace between two days, per currency and day as booked. */
export function monthlyTotalsByCurrency(
  transactions: Repository<Transaction>,
  workspaceId: string,
  { start, end }: { start: Date; end: Date },
): Promise<Array<DayRow<'income' | 'spent' | 'count'>>> {
  return (
    transactions
      .createQueryBuilder('t')
      .select('t.currency', 'currency')
      .addSelect(DAY_SQL, 'day')
      // Rows sharing an amount are one bucket with a count, each converted and rounded on its own.
      .addSelect(`CASE WHEN ${incomeSideSql('t')} THEN ${flowAmountSql('t')} ELSE 0 END`, 'income')
      .addSelect(
        `CASE WHEN ${spendingSideSql('t')} THEN ${netFlowAmountSql('t')} ELSE 0 END`,
        'spent',
      )
      .addSelect('COUNT(*)', 'count')
      .where('t.workspace_id = :workspaceId', { workspaceId })
      .andWhere('t.transaction_date >= :start', { start })
      .andWhere('t.transaction_date <= :end', { end })
      .andWhere('t.is_duplicate = false')
      .andWhere('t.transfer_pair_id IS NULL')
      .andWhere(flowsSql('t'))
      .groupBy('1')
      .addGroupBy('2')
      .addGroupBy('3')
      .addGroupBy('4')
      .getRawMany<DayRow<'income' | 'spent' | 'count'>>()
  );
}
