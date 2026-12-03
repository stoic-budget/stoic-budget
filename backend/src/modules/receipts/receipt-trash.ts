import { ConflictException } from '@nestjs/common';
import { IsNull, type Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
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

/** A restore's claim on a trashed receipt stops counting after this long (the restore died). */
export const RESTORE_CLAIM_MINUTES = 10;

/** Whether a restore is working on this receipt right now. */
export function isBeingRestored(receipt: Pick<Receipt, 'restoringAt'>, now = new Date()): boolean {
  const claimed = receipt.restoringAt;
  return !!claimed && now.getTime() - claimed.getTime() < RESTORE_CLAIM_MINUTES * 60_000;
}

/** Refuses (409) while a restore works on the receipt: a trashed receipt is then not a no-op to delete. */
export async function assertNotBeingRestored(
  receipts: Repository<Receipt>,
  { id, workspaceId }: { id: string; workspaceId: string },
): Promise<void> {
  const trashed = await receipts.findOne({
    where: { id, workspaceId },
    withDeleted: true,
    select: { id: true, restoringAt: true },
  });
  if (trashed && isBeingRestored(trashed)) {
    throw new ConflictException(appError('RECEIPT_RESTORE_IN_PROGRESS'));
  }
}
