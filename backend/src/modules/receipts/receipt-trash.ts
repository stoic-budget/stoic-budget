import { IsNull, type Repository } from 'typeorm';
import type { Receipt } from '../../entities/receipt.entity';

/**
 * Puts a receipt in the trash (#649): the row, its tags and its files stay, and
 * every read skips it (`Receipt.deletedAt`). The audit events of the expense rows
 * its delete took are kept on it: undoing them is how a restore brings the
 * expense back. Scoped to the workspace, and a no-op for a receipt already trashed.
 */
export async function trashReceipt(
  receipts: Repository<Receipt>,
  { id, workspaceId }: { id: string; workspaceId: string },
  expenseAuditIds: readonly string[],
): Promise<void> {
  await receipts.update(
    { id, workspaceId, deletedAt: IsNull() },
    {
      deletedAt: new Date(),
      trashedExpenseAuditIds: expenseAuditIds.length > 0 ? [...expenseAuditIds] : null,
    },
  );
}
