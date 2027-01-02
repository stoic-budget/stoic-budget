import { ConflictException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import { AuditAction, type AuditEvent, EntityType } from '../../../entities/audit-event.entity';
import { Statement } from '../../../entities/statement.entity';
import { lockRestore } from '../../transactions/helpers/restore-look-alikes';
import { takeBackStatementRows } from '../../transactions/helpers/take-back-rows';
import type { RollbackResult } from '../interfaces/audit-event.interface';

type Entry = Pick<AuditEvent, 'id' | 'entityType' | 'action' | 'entityId' | 'workspaceId' | 'meta'>;

const isTrash = (event: Entry) =>
  event.entityType === EntityType.STATEMENT &&
  event.action === AuditAction.DELETE &&
  event.meta?.source === 'trash';

/**
 * Of these trash entries, the ones whose trash the statement is still in: it
 * is in the trash, and no later trash or restore of it is logged (a restore
 * logs a rollback). The Storage page's trash and restore log nothing, so a
 * trash made there is not told apart from the one logged.
 */
async function stillTrashed(manager: EntityManager, workspaceId: string, ids: string[]) {
  if (ids.length === 0) {
    return new Set<string>();
  }
  const open = (await manager.query(
    `SELECT e.id FROM audit_events e
       JOIN statements s ON s.id = e.entity_id AND s.workspace_id = e.workspace_id
      WHERE e.id = ANY($1::uuid[]) AND e.workspace_id = $2 AND s.deleted_at IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM audit_events later
           WHERE later.workspace_id = e.workspace_id AND later.entity_type = e.entity_type
             AND later.entity_id = e.entity_id AND later.action IN ('delete', 'rollback')
             AND later.created_at > e.created_at)`,
    [ids, workspaceId],
  )) as Array<{ id: string }>;
  return new Set(open.map(row => row.id));
}

/** The statement trash entries on a page of the log that undoing would still bring back. */
export async function openStatementTrashes(
  manager: EntityManager,
  workspaceId: string,
  events: readonly Entry[],
): Promise<Set<string>> {
  return stillTrashed(
    manager,
    workspaceId,
    events.filter(isTrash).map(event => event.id),
  );
}

/**
 * Undoing a statement's trash brings it back as a restore from the trash does:
 * out of the trash, its rows counted again. The snapshot the trash kept is not
 * written back, since the statement may have changed since. A trash restored
 * or repeated since is refused, and one deleted for good says so. Answers null
 * for any other entry.
 */
export async function undoStatementTrash(
  manager: EntityManager,
  event: Entry,
): Promise<RollbackResult | null> {
  const { entityId: id, workspaceId } = event;
  if (!(isTrash(event) && workspaceId)) {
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
      throw new NotFoundException(appError('STATEMENT_NOT_FOUND'));
    }
    // Restored or trashed again since: the later change is the one to undo, and nothing is written.
    if (!((await stillTrashed(tx, workspaceId, [event.id])).has(event.id) && row.deleted_at)) {
      throw new ConflictException(appError('AUDIT_ROLLBACK_CHANGED_SINCE'));
    }
    await tx.getRepository(Statement).update({ id, workspaceId }, { deletedAt: null });
    await takeBackStatementRows(tx, workspaceId, [id], new Map([[id, row.deleted_at]]));
    return { success: true, message: 'Delete rolled back' };
  });
}
