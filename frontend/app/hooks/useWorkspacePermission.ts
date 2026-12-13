'use client';

import { useContext } from 'react';
import { type Workspace, WorkspaceDataContext } from '@/app/contexts/WorkspaceContext';
import { usePermissions } from './usePermissions';

/** The member toggle that opens a write to a plain member; null: owner and admin only. */
export type MemberGate = 'canEditStatements' | 'canEditCategories' | null;

/**
 * Whether the role held in this workspace allows a write, as the API decides it
 * (`backend/src/common/authz/workspace-permissions.ts`): owner and admin write,
 * a member only where the toggle says so, a viewer or accountant never, and an
 * opened past version is read-only for everyone.
 */
export function workspaceRoleCanWrite(
  workspace: Pick<Workspace, 'kind' | 'memberRole' | 'memberPermissions'> | null | undefined,
  gate: MemberGate,
): boolean {
  if (!workspace || workspace.kind === 'version') return false;
  const role = workspace.memberRole;
  if (role === 'owner' || role === 'admin') return true;
  if (role === 'member' && gate) return workspace.memberPermissions?.[gate] === true;
  return false;
}

/**
 * A write permission from the account role (the instance admin) or from the
 * role in the open workspace: an account with the plain "user" role still owns
 * its workspaces (#1358).
 */
export function useWorkspacePermission(permission: string, gate: MemberGate): boolean {
  const { hasPermission } = usePermissions();
  // Read directly: outside a provider (isolated tests) the context is undefined.
  const workspace = useContext(WorkspaceDataContext)?.currentWorkspace;
  return hasPermission(permission) || workspaceRoleCanWrite(workspace, gate);
}
