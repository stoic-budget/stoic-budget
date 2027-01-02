import { ForbiddenException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import type { CompleteOnboardingBody } from '../../contracts';
import type { Workspace } from '../../entities/workspace.entity';
import { type WorkspaceMember, WorkspaceRole } from '../../entities/workspace-member.entity';
import { saveChangedColumns } from '../workspaces/save-changed-columns';

/**
 * Onboarding may be sent again later, and someone who joined by invitation has
 * the inviter's workspace as their home one: its answers change that workspace
 * only for its owner or an admin, as the workspace settings require.
 */
export async function assertMayEditOnboardingWorkspace(
  members: Repository<WorkspaceMember>,
  workspaceId: string,
  userId: string,
): Promise<void> {
  const membership = await members.findOne({ where: { workspaceId, userId } });
  if (!(membership && [WorkspaceRole.OWNER, WorkspaceRole.ADMIN].includes(membership.role))) {
    throw new ForbiddenException(appError('WORKSPACE_ADMIN_REQUIRED_TO_EDIT_SETTINGS'));
  }
}

/**
 * Onboarding's workspace answers (name, currency, background) applied to
 * the workspace, and whether its currency changed: that is announced like
 * any other currency change (#648).
 */
export function applyOnboardingWorkspace(
  workspace: Workspace,
  dto: CompleteOnboardingBody,
): { currencyChanged: boolean } {
  const before = workspace.currency;
  if (dto.workspaceName != null) {
    const workspaceName = dto.workspaceName.trim();
    if (workspaceName.length > 0) {
      workspace.name = workspaceName;
    }
  }

  if (dto.workspaceCurrency != null) {
    const workspaceCurrency = dto.workspaceCurrency.trim().toUpperCase();
    if (workspaceCurrency.length > 0) {
      workspace.currency = workspaceCurrency;
    }
  }

  if (dto.workspaceBackgroundImage != null) {
    const workspaceBackgroundImage = dto.workspaceBackgroundImage.trim();
    workspace.backgroundImage =
      workspaceBackgroundImage.length > 0 ? workspaceBackgroundImage : null;
  }
  return { currencyChanged: workspace.currency !== before };
}

/** Applies the onboarding answers and writes only what they changed (#1877). */
export async function saveOnboardingWorkspace(
  workspaces: Repository<Workspace>,
  workspace: Workspace,
  dto: CompleteOnboardingBody,
): Promise<{ currencyChanged: boolean }> {
  const before = { ...workspace } as Workspace;
  const applied = applyOnboardingWorkspace(workspace, dto);
  await saveChangedColumns(workspaces, before, workspace);
  return applied;
}
