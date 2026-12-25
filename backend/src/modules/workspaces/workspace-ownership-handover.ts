import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { type EntityManager, In, type Repository, type UpdateResult } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { resetWorkspaceZoneCache } from '../../common/utils/workspace-time-zone.util';
import {
  User,
  Workspace,
  WorkspaceMember,
  type WorkspaceMemberPermissions,
  WorkspaceRole,
} from '../../entities';

/**
 * Two handovers wait for each other, and a removal or a role change waits for a
 * handover, on this lock of the workspace row. FOR NO KEY UPDATE, not FOR UPDATE: rows that point at
 * the workspace (FOR KEY SHARE) can still be written meanwhile.
 */
const ROW_LOCK = { mode: 'for_no_key_update' } as const;

/** A handover's update that met no row: the member left meanwhile; nothing is kept. */
function touchedOne(result: UpdateResult): void {
  if (result.affected !== 1) {
    throw new NotFoundException(appError('MEMBER_NOT_FOUND'));
  }
}

/**
 * Hands a workspace from its owner to another member: the workspace names the new
 * owner, the old owner becomes an admin and the new one the owner, all three or none
 * (#1855). The workspace row is locked first, then both member rows, and the owner is
 * checked again under the lock. So a second handover sent at the same moment waits,
 * then finds the requester no longer owns the workspace and is refused, and a member
 * removed or an account deleted meanwhile refuses the handover instead of leaving the
 * workspace without an owner row: never two owners, never none (#1877).
 *
 * Returns the new owner's membership, with its role before the handover.
 */
export async function handOverOwnership(
  manager: EntityManager,
  workspaceId: string,
  fromUserId: string,
  toUserId: string,
): Promise<{ heir: WorkspaceMember; previousRole: WorkspaceRole }> {
  const handover = await manager.transaction(async tx => {
    const workspace = await tx.findOne(Workspace, { where: { id: workspaceId }, lock: ROW_LOCK });
    if (!workspace) {
      throw new NotFoundException(appError('WORKSPACE_NOT_FOUND'));
    }
    if (workspace.ownerId !== fromUserId) {
      throw new ConflictException(appError('WORKSPACE_OWNERSHIP_ALREADY_TRANSFERRED'));
    }

    // Locked before the workspace names the heir: that write share-locks the heir's
    // users row, and an account deletion holding the member row would then deadlock.
    const rows = await tx.find(WorkspaceMember, {
      where: { workspaceId, userId: In([fromUserId, toUserId]) },
      lock: ROW_LOCK,
    });
    const owner = rows.find(row => row.userId === fromUserId);
    if (!owner) {
      throw new NotFoundException(appError('WORKSPACE_OWNER_NOT_FOUND'));
    }
    const heir = rows.find(row => row.userId === toUserId);
    // Removed meanwhile, or a deleted account's row: no one to hand it to (#1855).
    if (!(heir && (await tx.exists(User, { where: { id: toUserId } })))) {
      throw new NotFoundException(appError('MEMBER_NOT_FOUND'));
    }

    const previousRole = heir.role;
    // Only the columns a handover changes: a whole-row save would put back a stale
    // locale or permissions another request wrote since these rows were read.
    touchedOne(await tx.update(Workspace, { id: workspaceId }, { ownerId: toUserId }));
    touchedOne(await tx.update(WorkspaceMember, { id: owner.id }, { role: WorkspaceRole.ADMIN }));
    touchedOne(
      await tx.update(
        WorkspaceMember,
        { id: heir.id },
        { role: WorkspaceRole.OWNER, permissions: null },
      ),
    );
    heir.role = WorkspaceRole.OWNER;
    heir.permissions = null;
    return { heir, previousRole };
  });
  // The day zone of a workspace without its own falls back to the owner's.
  resetWorkspaceZoneCache();
  return handover;
}

/**
 * Removes a member, unless they own the workspace by the time the removal runs: it
 * waits for a handover in progress and checks the row again, so the member a
 * handover just made owner is refused instead of leaving no owner row (#1877).
 */
export function removeMemberUnlessOwner(
  manager: EntityManager,
  workspaceId: string,
  memberId: string,
): Promise<void> {
  return manager.transaction(async tx => {
    const workspace = await tx.findOne(Workspace, { where: { id: workspaceId }, lock: ROW_LOCK });
    const member = await tx.findOne(WorkspaceMember, { where: { id: memberId, workspaceId } });
    if (!(workspace && member)) {
      throw new NotFoundException(appError('MEMBER_NOT_FOUND'));
    }
    if (member.role === WorkspaceRole.OWNER || member.userId === workspace.ownerId) {
      throw new ForbiddenException(appError('MEMBER_CANNOT_REMOVE_OWNER'));
    }
    await tx.remove(member);
  });
}

/**
 * Gives a member another role, unless their role is no longer the one the requester
 * saw: it waits for a handover in progress and reads the row again, so the member a
 * handover just made owner (or someone made admin meanwhile) is refused with a 409
 * instead of being demoted under a workspace that names them owner (#1877).
 */
export function changeRoleIfUnchanged(
  manager: EntityManager,
  workspaceId: string,
  memberId: string,
  seen: WorkspaceRole,
  role: WorkspaceRole,
): Promise<void> {
  return manager.transaction(async tx => {
    await tx.findOne(Workspace, { where: { id: workspaceId }, lock: ROW_LOCK });
    const member = await tx.findOne(WorkspaceMember, {
      where: { id: memberId, workspaceId },
      lock: ROW_LOCK,
    });
    if (!member) {
      throw new NotFoundException(appError('MEMBER_NOT_FOUND'));
    }
    if (member.role !== seen) {
      throw new ConflictException(appError('MEMBER_ROLE_CHANGED_MEANWHILE'));
    }
    // Only members carry toggles; the columns alone, as a handover writes them.
    const permissions = role === WorkspaceRole.MEMBER ? {} : { permissions: null };
    touchedOne(await tx.update(WorkspaceMember, { id: memberId }, { role, ...permissions }));
  });
}

/**
 * Writes a member's toggles, on `member` too, only while they are still a plain
 * member: the update waits for a handover holding the row and then matches nothing
 * if it made them owner, so the toggles never land on an owner and a stale role is
 * never written back (#1877). A member removed meanwhile is a 404, as for a role change.
 */
export async function setPermissionsIfMember(
  members: Repository<WorkspaceMember>,
  member: WorkspaceMember,
  permissions: WorkspaceMemberPermissions,
): Promise<void> {
  const { id, workspaceId } = member;
  const written = await members.update(
    { id, workspaceId, role: WorkspaceRole.MEMBER },
    { permissions },
  );
  if (written.affected !== 1) {
    // Removed meanwhile: the same answer a role change gives. Still there: another role.
    if (!(await members.exists({ where: { id, workspaceId } }))) {
      throw new NotFoundException(appError('MEMBER_NOT_FOUND'));
    }
    throw new ConflictException(appError('MEMBER_ROLE_CHANGED_MEANWHILE'));
  }
  member.permissions = permissions;
}
