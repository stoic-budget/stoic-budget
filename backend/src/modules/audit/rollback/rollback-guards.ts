import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import { assertWritableRows } from '../../../common/utils/private-row-writes.util';
import { WorkspaceRole } from '../../../entities/workspace-member.entity';

interface Asker {
  workspaceId: string;
  role: WorkspaceRole | null;
  /** The asker's membership in the workspace: whose private rows are theirs. */
  selfMemberId: string | null;
}

/**
 * Who may undo this entry of the workspace's activity log (#1774), checked
 * before anything is written:
 * - the owner and the admins, by their role in the workspace; others are refused;
 * - a change to the workspace itself (its name, its settings) only the owner;
 * - a change to, or the delete of, another member's private row is not found,
 *   as that row reads everywhere else;
 * - a delete whose row is back already is refused.
 * An entry of another workspace is left to `AuditService.rollback`, which does not find it.
 */
export async function assertMayRollBack(
  manager: EntityManager,
  eventId: string,
  { workspaceId, role, selfMemberId }: Asker,
): Promise<void> {
  if (role !== WorkspaceRole.OWNER && role !== WorkspaceRole.ADMIN) {
    throw new ForbiddenException(appError('AUDIT_ROLLBACK_OWNER_OR_ADMIN_ONLY'));
  }
  const [entry] = (await manager.query(
    `SELECT entity_type, entity_id, action,
            (diff -> 'before' ->> 'isPrivate') = 'true' AS was_private,
            diff -> 'before' ->> 'ownerMemberId' AS owner_member_id
       FROM audit_events WHERE id = $1 AND workspace_id = $2`,
    [eventId, workspaceId],
  )) as Array<{
    entity_type: string;
    entity_id: string;
    action: string;
    was_private: boolean | null;
    owner_member_id: string | null;
  }>;
  if (!entry) return;
  if (entry.entity_type === 'workspace' && role !== WorkspaceRole.OWNER) {
    throw new ForbiddenException(appError('AUDIT_ROLLBACK_WORKSPACE_OWNER_ONLY'));
  }
  if (entry.entity_type !== 'transaction') return;
  if (entry.action !== 'delete') {
    await assertWritableRows(manager, workspaceId, [entry.entity_id], selfMemberId);
    return;
  }
  if (entry.was_private && entry.owner_member_id !== selfMemberId) {
    throw new NotFoundException(appError('TRANSACTION_NOT_FOUND'));
  }
  const back = (await manager.query(
    'SELECT 1 FROM transactions WHERE id = $1 AND workspace_id = $2',
    [entry.entity_id, workspaceId],
  )) as unknown[];
  if (back.length > 0) {
    throw new ConflictException(appError('TRANSACTION_ALREADY_BACK'));
  }
}
