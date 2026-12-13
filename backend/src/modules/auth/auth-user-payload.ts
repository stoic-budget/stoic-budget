import type { Repository } from 'typeorm';
import type { User, WorkspaceMember } from '../../entities';
import type { AuthResponseDto } from './dto/auth-response.dto';

/**
 * The last open workspace, unless it was deleted or the user left it since:
 * `last_workspace_id` has no foreign key, and a stale one sent every sign-in
 * into a workspace that answers 403 (#1388).
 */
async function reopenableWorkspaceId(
  members: Repository<WorkspaceMember>,
  user: User,
): Promise<string | null> {
  if (!user.lastWorkspaceId) return null;
  const membership = await members.findOne({
    where: { workspaceId: user.lastWorkspaceId, userId: user.id },
    select: { id: true },
  });
  return membership ? user.lastWorkspaceId : null;
}

/** The profile a sign-in answers with, for the client's first render. */
export async function authUserPayload(
  members: Repository<WorkspaceMember>,
  user: User,
): Promise<AuthResponseDto['user']> {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    workspaceId: user.workspaceId || null,
    // The workspace open at the last switch: the client reopens it after
    // login when the user still belongs to it, and the home one otherwise.
    lastWorkspaceId: await reopenableWorkspaceId(members, user),
    locale: user.locale,
    timeZone: user.timeZone ?? null,
    themePreference: user.themePreference,
    mapStylePreference: user.mapStylePreference ?? null,
    avatarUrl: user.avatarUrl ?? null,
    onboardingCompletedAt: user.onboardingCompletedAt?.toISOString() ?? null,
  };
}
