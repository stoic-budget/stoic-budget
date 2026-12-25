import { ConflictException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { Workspace, WorkspaceMember, WorkspaceRole } from '../../entities';

/**
 * Hands a workspace from its owner to another member: the workspace names the new
 * owner, the old owner becomes an admin and the new one the owner, all three or none
 * (#1855). The workspace row is locked first and the owner checked again under the
 * lock, so a second handover sent at the same moment waits, then finds the requester
 * no longer owns the workspace and is refused: never two owners (#1877).
 *
 * Returns the new owner's membership, with its role before the handover.
 */
export function handOverOwnership(
  manager: EntityManager,
  workspaceId: string,
  fromUserId: string,
  toUserId: string,
): Promise<{ heir: WorkspaceMember; previousRole: WorkspaceRole }> {
  return manager.transaction(async tx => {
    const workspace = await tx.findOne(Workspace, {
      where: { id: workspaceId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!workspace) {
      throw new NotFoundException(appError('WORKSPACE_NOT_FOUND'));
    }
    if (workspace.ownerId !== fromUserId) {
      throw new ConflictException(appError('WORKSPACE_OWNERSHIP_ALREADY_TRANSFERRED'));
    }

    const owner = await tx.findOne(WorkspaceMember, { where: { workspaceId, userId: fromUserId } });
    if (!owner) {
      throw new NotFoundException(appError('WORKSPACE_OWNER_NOT_FOUND'));
    }
    const heir = await tx.findOne(WorkspaceMember, {
      where: { workspaceId, userId: toUserId },
      relations: { user: true },
    });
    // Removed meanwhile, or a deleted account's row: no one to hand it to (#1855).
    if (!heir?.user) {
      throw new NotFoundException(appError('MEMBER_NOT_FOUND'));
    }

    const previousRole = heir.role;
    // Only the columns a handover changes: a whole-row save would put back a stale
    // locale or permissions another request wrote since these rows were read.
    await tx.update(Workspace, { id: workspaceId }, { ownerId: toUserId });
    await tx.update(WorkspaceMember, { id: owner.id }, { role: WorkspaceRole.ADMIN });
    await tx.update(
      WorkspaceMember,
      { id: heir.id },
      { role: WorkspaceRole.OWNER, permissions: null },
    );
    heir.role = WorkspaceRole.OWNER;
    heir.permissions = null;
    return { heir, previousRole };
  });
}
