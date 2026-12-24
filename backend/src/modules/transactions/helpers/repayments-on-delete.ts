import { type EntityManager, In, Not } from 'typeorm';
import { taxLockedConflict } from '../../../common/utils/tax-lock.util';
import { Transaction } from '../../../entities/transaction.entity';
import {
  type AuditWriter,
  categoryForRepayment,
  putBackByDelete,
  putBackCategoryOnUnlink,
  setCategoryByLink,
} from '../services/reimbursement-category';

/**
 * Before expenses are deleted: the repayments linked to them go back to the
 * category linking replaced, as Unlink puts them back. Left under the expense's
 * category with no expense, a repayment reads as negative spending (#1808).
 */
export async function putBackRepaymentsOf(
  manager: EntityManager,
  audit: AuditWriter,
  workspaceId: string,
  deletedIds: string[],
  actorId: string | null,
): Promise<void> {
  const repayments = await manager.getRepository(Transaction).find({
    where: { workspaceId, reimbursementOfId: In(deletedIds), id: Not(In(deletedIds)) },
    order: { id: 'ASC' },
  });
  // A repayment on a filed tax return keeps its category: the delete waits for the return to reopen.
  const locked = repayments.filter(repayment => repayment.taxLocked).length;
  if (locked > 0) {
    throw taxLockedConflict(locked);
  }
  for (const repayment of repayments) {
    await putBackCategoryOnUnlink(manager, audit, repayment, actorId, { byDelete: true });
  }
}

/**
 * Undo of a repayment's delete while its expense is still gone (both deleted
 * together, only the repayment undone): it comes back unlinked, so it goes back
 * to the category the link replaced, as a delete of the expense alone puts it.
 * Undoing the expense's delete later links and files it again (#1849).
 */
export async function putBackRestoredAlone(
  manager: EntityManager,
  audit: AuditWriter,
  restored: Transaction,
  expenseId: string,
  actorId: string | null,
): Promise<void> {
  const asLinked = { ...restored, reimbursementOfId: expenseId } as Transaction;
  await putBackCategoryOnUnlink(manager, audit, asLinked, actorId, { byDelete: true });
}

/**
 * Undo of that delete: a repayment linked to the expense again is filed as linking
 * files it, if the delete is what moved it and nobody changed its category since.
 */
export async function refileRepaymentsOf(
  manager: EntityManager,
  audit: AuditWriter,
  expense: Transaction,
  actorId: string | null,
): Promise<void> {
  const repayments = await manager.getRepository(Transaction).find({
    where: { workspaceId: expense.workspaceId, reimbursementOfId: expense.id },
    order: { id: 'ASC' },
  });
  for (const repayment of repayments) {
    if (!(await putBackByDelete(manager, repayment))) continue;
    const filed = await categoryForRepayment(manager, repayment, expense);
    if (filed) {
      await setCategoryByLink(manager, audit, repayment, expense.id, filed.categoryId, actorId);
    }
  }
}
