import { ForbiddenException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import {
  type Workspace,
  type WorkspaceInvitation,
  WorkspaceInvitationStatus,
  WorkspaceKind,
  type WorkspaceMember,
  WorkspaceRole,
} from '../../entities';

/**
 * The workspace the caller has open (`X-Workspace-Id`). One they are not a member
 * of is refused, never swapped for their home workspace: the Members tab would
 * list and change the wrong people (#1778). A past version opens only for its
 * owner, as everywhere else (WorkspaceContextGuard).
 */
export async function openWorkspaceOf(
  members: Repository<WorkspaceMember>,
  userId: string,
  workspaceId: string,
): Promise<Workspace> {
  const membership = await members.findOne({
    where: { workspaceId, userId },
    relations: { workspace: true },
  });
  if (!membership?.workspace) {
    throw new ForbiddenException(appError('WORKSPACE_NOT_A_MEMBER'));
  }
  const { workspace } = membership;
  if (workspace.kind === WorkspaceKind.VERSION && workspace.ownerId !== userId) {
    throw new ForbiddenException(appError('VERSION_OWNER_ONLY'));
  }
  return workspace;
}

/** `GET /workspaces/me`: a workspace's members and, for those who may invite, its open invitations. */
export async function workspaceOverview(
  repositories: {
    members: Repository<WorkspaceMember>;
    invitations: Repository<WorkspaceInvitation>;
  },
  workspace: Workspace,
  callerId: string,
  invitationLink: (token: string) => Promise<string>,
) {
  const members = await repositories.members.find({
    where: { workspaceId: workspace.id },
    relations: {
      user: true,
    },
    order: { createdAt: 'ASC' },
  });

  // Open invitations carry their tokens, so only those who may invite see
  // them: the home workspace of someone who joined by invitation is the
  // inviter's, and a viewer there must not get links meant for others.
  const callerRole = members.find(member => member.userId === callerId)?.role;
  const invitations =
    callerRole === WorkspaceRole.OWNER || callerRole === WorkspaceRole.ADMIN
      ? await repositories.invitations.find({
          where: { workspaceId: workspace.id, status: WorkspaceInvitationStatus.PENDING },
          order: { createdAt: 'DESC' },
        })
      : [];

  const invitationResponses = await Promise.all(
    invitations.map(async invite => ({
      id: invite.id,
      email: invite.email,
      role: invite.role,
      permissions: invite.permissions,
      status: invite.status,
      token: invite.token,
      expiresAt: invite.expiresAt,
      createdAt: invite.createdAt,
      link: await invitationLink(invite.token),
    })),
  );

  return {
    workspace: {
      id: workspace.id,
      name: workspace.name,
      ownerId: workspace.ownerId,
      createdAt: workspace.createdAt,
    },
    members: members.map(member => ({
      id: member.userId,
      /** The membership row, which is what owns transactions and wallets. */
      memberId: member.id,
      email: member.user?.email,
      name: member.user?.name,
      avatarUrl: member.user?.avatarUrl,
      timeZone: member.user?.timeZone,
      role: member.role,
      permissions: member.permissions,
      joinedAt: member.createdAt,
    })),
    invitations: invitationResponses,
  };
}
