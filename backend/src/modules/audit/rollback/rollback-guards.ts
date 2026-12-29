import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import { assertWritableRows } from '../../../common/utils/private-row-writes.util';
import { AuditAction, EntityType } from '../../../entities/audit-event.entity';
import { Workspace } from '../../../entities/workspace.entity';
import { WorkspaceRole } from '../../../entities/workspace-member.entity';
import {
  changedWorkspaceFields,
  WORKSPACE_DISPLAY_FIELDS,
  writableWorkspaceFields,
} from './workspace-rollback';

export interface Asker {
  workspaceId: string;
  role: WorkspaceRole | null;
  /** The asker's membership in the workspace: whose private rows are theirs. */
  selfMemberId: string | null;
  /** The server's administrator, who keeps the rollbacks only they could make before. */
  serverAdmin: boolean;
}

type Entry = Parameters<typeof changedWorkspaceFields>[0] & { entityType: string };

/**
 * The rollbacks a workspace's owner and admins may make, those that check what
 * changed since and come back once: a transaction's edit or delete, and a
 * change to how the workspace looks (its name, colour, icon, description,
 * background). Statements, categories, tables, a transaction's creation and the
 * workspace's settings write an old snapshot back as it is: those stay with the
 * server's administrator.
 */
export function rollbackForWorkspaceRoles(entry: Entry): boolean {
  if (entry.entityType === EntityType.TRANSACTION) {
    return entry.action === AuditAction.UPDATE || entry.action === AuditAction.DELETE;
  }
  if (entry.entityType !== EntityType.WORKSPACE) return false;
  const fields = changedWorkspaceFields(entry)?.fields ?? [];
  return fields.length > 0 && fields.every(field => WORKSPACE_DISPLAY_FIELDS.has(field));
}

/**
 * Who may undo this entry of the workspace's activity log (#1774), checked
 * before anything is written:
 * - the owner and the admins, by their role in the workspace; others are refused;
 * - a workspace entry with nothing a rollback writes back, for everyone alike;
 * - only the rollbacks `rollbackForWorkspaceRoles` names, unless they run the server;
 * - a change to the workspace itself (its name, its look) only the owner;
 * - a change to, or the delete of, another member's private row is not found,
 *   as that row reads everywhere else; one whose owner has left says so;
 * - a delete whose row is back already is refused.
 * An entry of another workspace is left to `AuditService.rollback`, which does not find it.
 */
export async function assertMayRollBack(
  manager: EntityManager,
  eventId: string,
  { workspaceId, role, selfMemberId, serverAdmin }: Asker,
): Promise<void> {
  if (role !== WorkspaceRole.OWNER && role !== WorkspaceRole.ADMIN) {
    throw new ForbiddenException(appError('AUDIT_ROLLBACK_OWNER_OR_ADMIN_ONLY'));
  }
  const [entry] = (await manager.query(
    `SELECT entity_type, entity_id, action, workspace_id, diff, meta,
            (diff -> 'before' ->> 'isPrivate') = 'true' AS was_private,
            diff -> 'before' ->> 'ownerMemberId' AS owner_member_id
       FROM audit_events WHERE id = $1 AND workspace_id = $2`,
    [eventId, workspaceId],
  )) as Array<{
    entity_type: string;
    entity_id: string;
    action: string;
    workspace_id: string;
    diff: Entry['diff'];
    meta: Entry['meta'];
    was_private: boolean | null;
    owner_member_id: string | null;
  }>;
  if (!entry) return;
  const asEntry = {
    entityType: entry.entity_type,
    action: entry.action as AuditAction,
    entityId: entry.entity_id,
    workspaceId: entry.workspace_id,
    diff: entry.diff,
    meta: entry.meta,
  };
  // What nobody can roll back is refused alike for everyone, before who asks.
  if (entry.entity_type === EntityType.WORKSPACE) {
    writableWorkspaceFields(asEntry, manager.connection.getMetadata(Workspace));
  }
  if (!(serverAdmin || rollbackForWorkspaceRoles(asEntry))) {
    throw new BadRequestException(appError('AUDIT_ROLLBACK_NOT_HERE'));
  }
  if (entry.entity_type === EntityType.WORKSPACE && role !== WorkspaceRole.OWNER) {
    throw new ForbiddenException(appError('AUDIT_ROLLBACK_WORKSPACE_OWNER_ONLY'));
  }
  if (entry.entity_type !== 'transaction') return;
  if (entry.action !== 'delete') {
    await assertWritableRows(manager, workspaceId, [entry.entity_id], selfMemberId);
    return;
  }
  if (entry.was_private && entry.owner_member_id !== selfMemberId) {
    // Its owner has left: say so, rather than "not found" for a row the log shows.
    const owner = (await manager.query(
      'SELECT 1 FROM workspace_members WHERE id = $1 AND workspace_id = $2',
      [entry.owner_member_id, workspaceId],
    )) as unknown[];
    if (entry.owner_member_id && owner.length === 0) {
      throw new ConflictException(appError('AUDIT_ROLLBACK_OWNER_LEFT'));
    }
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
