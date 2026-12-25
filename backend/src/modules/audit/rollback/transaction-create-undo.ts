import { Logger } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { AuditAction, type AuditEvent } from '../../../entities/audit-event.entity';
import { Transaction } from '../../../entities/transaction.entity';
import { deletePromotingCopies } from '../../transactions/helpers/promote-copies';
import { sendBackBeforeDirectDelete } from '../../transactions/helpers/rows-deleted-directly';
import type { RollbackResult } from '../interfaces/audit-event.interface';

const logger = new Logger('RollbackService');

/**
 * Undo of a transaction's "created" entry: the row goes, and a receipt approved
 * onto it (the expense a receipt's approval booked) goes back to Review rather
 * than staying "Approved" with nothing behind it (#1884). A transaction entry
 * that is neither a create, an edit nor a delete is not undone.
 */
export async function undoTransactionCreate(
  manager: EntityManager,
  event: AuditEvent,
): Promise<RollbackResult> {
  if (event.action !== AuditAction.CREATE) {
    return { success: false, message: `Rollback not supported for action ${event.action}` };
  }
  try {
    await manager.transaction(async tx => {
      const row = await tx.findOne(Transaction, {
        select: { id: true, workspaceId: true },
        where: { id: event.entityId, ...(event.workspaceId && { workspaceId: event.workspaceId }) },
      });
      if (!row) return;
      const going = await sendBackBeforeDirectDelete(tx, row.workspaceId, [row.id]);
      await deletePromotingCopies(tx.getRepository(Transaction), row.workspaceId, going);
    });
    return { success: true, message: 'Create rolled back' };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error(`Rollback failed: ${message}`);
    return { success: false, message };
  }
}
