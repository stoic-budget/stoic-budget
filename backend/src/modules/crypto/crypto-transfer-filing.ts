import type { EntityManager } from 'typeorm';
import { Transaction } from '../../entities/transaction.entity';
import { hasDecidedCategory } from '../classification/engine/category-decision';
import type { ClassificationService } from '../classification/services/classification.service';
import { followPayeeFlags } from '../payees/payee-flow-rule';
import { applyRememberedHabits } from '../tags/habit-memory';
import type { TaxAssignmentService } from '../tax/tax-assignment.service';

export type TransferFilingDeps = {
  classification: Pick<ClassificationService, 'categoriesForPayees'>;
  tax: Pick<TaxAssignmentService, 'reassess'>;
};

/**
 * Files transfers that now belong to a named address the way a row moved to
 * a payee is filed (`PayeesService.setTransactionPayee`): a category nobody
 * decided follows the payee's default, a habit that remembers the payee marks
 * the row, the payee's "count every transfer" rule ticks it (payee-flow-rule),
 * and the tax assessment is read again. The rows were written with
 * raw SQL, which no subscriber sees.
 */
export async function fileTransfersByPayee(
  manager: EntityManager,
  deps: TransferFilingDeps,
  workspaceId: string,
  ids: readonly string[],
): Promise<void> {
  if (ids.length === 0) {
    return;
  }
  const rows = await manager
    .getRepository(Transaction)
    .createQueryBuilder('t')
    .select(['t.id', 't.payeeId', 't.categoryId', 't.categorySource', 't.isPrivate', 't.taxLocked'])
    .where('t.workspaceId = :workspaceId', { workspaceId })
    .andWhere('t.id IN (:...ids)', { ids })
    .andWhere('t.payeeId IS NOT NULL')
    .getMany();
  const open = rows.filter(row => !(hasDecidedCategory(row) || row.taxLocked));
  const matches = await deps.classification.categoriesForPayees(workspaceId, [
    ...new Set(open.map(row => row.payeeId as string)),
  ]);
  for (const row of open) {
    const match = matches.get(row.payeeId as string);
    if (match) {
      await manager.update(
        Transaction,
        { id: row.id, workspaceId },
        {
          categoryId: match.categoryId,
          categorySource: match.source,
          categoryReason: match.reason,
        },
      );
    }
  }
  await applyRememberedHabits(
    manager,
    rows.map(row => row.id),
  );
  await followPayeeFlags(manager, workspaceId, ids);
  await deps.tax.reassess(workspaceId, { ids: rows.map(row => row.id) });
}
