import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import { AuditAction, type AuditEvent, EntityType } from '../../../entities/audit-event.entity';
import { Statement } from '../../../entities/statement.entity';
import { lockRestore } from '../../transactions/helpers/restore-look-alikes';
import { takeBackStatementRows } from '../../transactions/helpers/take-back-rows';
import type { RollbackResult } from '../interfaces/audit-event.interface';

/**
 * Undoing a statement's trash brings it back as a restore from the trash does:
 * out of the trash, its rows counted again. The snapshot the trash kept is not
 * written back, since the statement may have changed since. Answers null for
 * any other entry, and for a statement deleted for good.
 */
export async function undoStatementTrash(
  manager: EntityManager,
  event: Pick<AuditEvent, 'entityType' | 'action' | 'entityId' | 'workspaceId'>,
): Promise<RollbackResult | null> {
  const { entityId: id, workspaceId } = event;
  if (
    event.entityType !== EntityType.STATEMENT ||
    event.action !== AuditAction.DELETE ||
    !workspaceId
  ) {
    return null;
  }
  return manager.transaction(async tx => {
    // The order a restore takes its locks in: the copies, then the statement's row.
    await lockRestore(tx, workspaceId);
    const [row] = (await tx.query(
      'SELECT deleted_at FROM statements WHERE id = $1 AND workspace_id = $2 FOR UPDATE',
      [id, workspaceId],
    )) as Array<{ deleted_at: Date | null }>;
    if (!row) {
      return null;
    }
    // Restored since: the later change is the one to undo, and nothing is written.
    if (!row.deleted_at) {
      throw new ConflictException(appError('AUDIT_ROLLBACK_CHANGED_SINCE'));
    }
    await tx.getRepository(Statement).update({ id, workspaceId }, { deletedAt: null });
    await takeBackStatementRows(tx, workspaceId, [id], new Map([[id, row.deleted_at]]));
    return { success: true, message: 'Delete rolled back' };
  });
}
