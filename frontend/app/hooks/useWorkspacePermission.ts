'use client';

import { useContext } from 'react';
import { type Workspace, WorkspaceDataContext } from '@/app/contexts/WorkspaceContext';
import { usePermissions } from './usePermissions';

type MemberGate = 'canEditStatements' | 'canEditCategories';

/**
 * The writes the frontend asks the open workspace about, with the member toggle
 * that opens each (null: owner and admin only), as `MEMBER_PERMISSION_GATES` in
 * `backend/src/common/authz/workspace-permissions.ts` has them. A permission
 * not listed is never granted by the workspace role.
 */
const WORKSPACE_WRITES: Readonly<Record<string, MemberGate | null>> = {
  'category.edit': 'canEditCategories',
  'category.delete': 'canEditCategories',
  'transaction.edit': 'canEditStatements',
  'wallet.edit': null,
};

type WorkspaceRoles = Pick<Workspace, 'kind' | 'memberRole' | 'memberPermissions'>;

/**
 * Whether the role held in this workspace allows a write, as the API decides it:
 * owner and admin write, a member only where the toggle says so, a viewer or
 * accountant never.
 */
export function workspaceRoleCanWrite(
  workspace: WorkspaceRoles | null | undefined,
  permission: string,
): boolean {
  if (!(workspace && permission in WORKSPACE_WRITES)) return false;
  const role = workspace.memberRole;
  if (role === 'owner' || role === 'admin') return true;
  const gate = WORKSPACE_WRITES[permission];
  if (role === 'member' && gate) return workspace.memberPermissions?.[gate] === true;
  return false;
}

/**
 * A write permission from the account role (the instance admin) or from the
 * role in the open workspace: an account with the plain "user" role still owns
 * its workspaces (#1358). An opened past version is read-only for everyone,
 * the instance admin included (the API answers VERSION_READ_ONLY).
 */
export function useWorkspacePermission(permission: string): boolean {
  const { hasPermission } = usePermissions();
  // Read directly: outside a provider (isolated tests) the context is undefined.
  const workspace = useContext(WorkspaceDataContext)?.currentWorkspace;
  if (workspace?.kind === 'version') return false;
  return hasPermission(permission) || workspaceRoleCanWrite(workspace, permission);
}
