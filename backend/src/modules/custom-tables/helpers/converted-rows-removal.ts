import type { EntityManager } from 'typeorm';
import { Transaction } from '../../../entities/transaction.entity';
import { putBackRepaymentsOf } from '../../transactions/helpers/repayments-on-delete';
import { lockDeleteClosure } from '../../transactions/helpers/transaction-delete-links';
import type { AuditWriter } from '../../transactions/services/reimbursement-category';

/**
 * Converting a table again replaces its statement's rows. A repayment linked to
 * one of them goes back to its own category first, as when the expense is
 * deleted: under the expense's category with no expense, it reads as negative
 * spending (#1945). Locked as a row delete locks them, in one transaction.
 */
export async function removeConvertedRows(
  manager: EntityManager,
  audit: AuditWriter,
  workspaceId: string,
  statementId: string,
  userId: string,
): Promise<void> {
  await manager.transaction(async tx => {
    const transactions = tx.getRepository(Transaction);
    const rows = await transactions.find({
      where: { workspaceId, statementId },
      select: { id: true },
    });
    const rowIds = rows.map(row => row.id);
    if (rowIds.length > 0) {
      await lockDeleteClosure(tx, workspaceId, rowIds);
      await putBackRepaymentsOf(tx, audit, workspaceId, rowIds, userId);
    }
    await transactions.delete({ workspaceId, statementId });
  });
}
