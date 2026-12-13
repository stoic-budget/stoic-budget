import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { type Workspace, WorkspaceDataContext } from '@/app/contexts/WorkspaceContext';
import type { User } from './useAuth';

const auth = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('./useAuth', () => ({ useAuth: () => ({ user: auth.user }) }));

import { useWorkspacePermission, workspaceRoleCanWrite } from './useWorkspacePermission';

type Ws = Pick<Workspace, 'kind' | 'memberRole' | 'memberPermissions'>;
const ws = (memberRole: string, memberPermissions: Record<string, boolean> | null = null): Ws => ({
  kind: 'standard',
  memberRole,
  memberPermissions,
});

describe('workspaceRoleCanWrite', () => {
  it.each(['owner', 'admin'])('an %s writes', role => {
    expect(workspaceRoleCanWrite(ws(role), 'category.edit')).toBe(true);
    expect(workspaceRoleCanWrite(ws(role), 'wallet.edit')).toBe(true);
  });

  it('a member writes only where the toggle for that permission is on', () => {
    const categories = ws('member', { canEditCategories: true });
    expect(workspaceRoleCanWrite(categories, 'category.edit')).toBe(true);
    expect(workspaceRoleCanWrite(categories, 'transaction.edit')).toBe(false);
    expect(workspaceRoleCanWrite(ws('member', { canEditStatements: true }), 'category.edit')).toBe(false);
    expect(workspaceRoleCanWrite(ws('member', { canEditStatements: true }), 'transaction.edit')).toBe(true);
    expect(workspaceRoleCanWrite(ws('member'), 'category.edit')).toBe(false);
    expect(workspaceRoleCanWrite(ws('member', { canEditCategories: true, canEditStatements: true }), 'wallet.edit')).toBe(false);
  });

  it.each(['viewer', 'accountant'])('a %s never writes', role => {
    expect(workspaceRoleCanWrite(ws(role, { canEditCategories: true }), 'category.edit')).toBe(false);
  });

  // The backend keeps user.manage and api_key.manage to the instance admin.
  it('grants nothing it does not list, even to an owner', () => {
    expect(workspaceRoleCanWrite(ws('owner'), 'user.manage')).toBe(false);
  });

  it('no workspace yet: no write', () => {
    expect(workspaceRoleCanWrite(null, 'category.edit')).toBe(false);
  });
});

describe('useWorkspacePermission', () => {
  const render = (role: string, workspace: Ws | null) => {
    auth.user = { role, permissions: [] } as unknown as User;
    const wrapper = ({ children }: { children: ReactNode }) => (
      <WorkspaceDataContext.Provider
        value={{
          currentWorkspace: workspace as Workspace | null,
          workspaces: [],
          loading: false,
          error: null,
        }}
      >
        {children}
      </WorkspaceDataContext.Provider>
    );
    return renderHook(() => useWorkspacePermission('category.edit'), {
      wrapper,
    }).result.current;
  };

  // #1358: an account with the plain "user" role owns its workspace and may edit rules.
  it('a "user" account that owns the workspace may edit', () => {
    expect(render('user', ws('owner'))).toBe(true);
  });

  it('a "user" account invited as viewer may not', () => {
    expect(render('user', ws('viewer'))).toBe(false);
  });

  it('the instance admin may, whatever the membership', () => {
    expect(render('admin', null)).toBe(true);
  });

  it('an opened past version is read-only, even for the instance admin and the owner', () => {
    expect(render('admin', { ...ws('owner'), kind: 'version' })).toBe(false);
    expect(render('user', { ...ws('owner'), kind: 'version' })).toBe(false);
  });
});
