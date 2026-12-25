import type { Repository } from 'typeorm';
import type { CompleteOnboardingBody } from '../../contracts';
import type { Workspace } from '../../entities/workspace.entity';
import { saveChangedColumns } from '../workspaces/save-changed-columns';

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
