import type { Repository } from 'typeorm';
import type { Transaction } from '../../../entities/transaction.entity';
import { countsInBudgetSql } from '../../budgets/spending-rows';

/**
 * Marks each listed row with whether a budget of its category counts it, by the
 * rule the budget's own spent figure follows (`countsInBudgetSql`): a transfer
 * leg booked to a budgeted category is listed under it, but no budget has it.
 */
export async function withBudgetCounted<T extends { id: string }>(
  transactions: Repository<Transaction>,
  workspaceId: string,
  rows: T[],
): Promise<Array<T & { countsInBudget: boolean }>> {
  const ids = rows.map(row => row.id);
  const counted =
    ids.length > 0
      ? await transactions
          .createQueryBuilder('t')
          .select('t.id', 'id')
          .where('t.workspace_id = :workspaceId', { workspaceId })
          .andWhere('t.id IN (:...ids)', { ids })
          .andWhere(countsInBudgetSql('t'))
          .getRawMany<{ id: string }>()
      : [];
  const countedIds = new Set(counted.map(row => row.id));
  return rows.map(row => Object.assign(row, { countsInBudget: countedIds.has(row.id) }));
}
