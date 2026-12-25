import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type Workspace, WorkspaceDataContext } from '@/app/contexts/WorkspaceContext';
import type { AuditEvent } from '@/lib/api/audit';
import { useCanRollback } from './useCanRollback';

const auth = vi.hoisted(() => ({ user: { role: 'user' } as { role: string } | null }));
vi.mock('@/app/hooks/useAuth', () => ({ useAuth: () => auth }));
vi.mock('@/app/components/transactions/hooks/useWorkspaceMembers', () => ({
  useSelfMemberId: () => 'member-1',
}));

const deleted = {
  entityType: 'transaction',
  entityId: 'transaction-1',
  workspaceId: 'workspace-1',
  action: 'delete',
  diff: null,
  meta: null,
} as unknown as AuditEvent;
const categoryEdit = { ...deleted, entityType: 'category', action: 'update' } as AuditEvent;

const canRollbackIn = (workspace: Partial<Workspace> | null, event = deleted) => {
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
  return renderHook(() => useCanRollback(), { wrapper }).result.current(event);
};

describe('useCanRollback (#1774)', () => {
  beforeEach(() => {
    auth.user = { role: 'user' };
  });

  it.each(['owner', 'admin'])('lets the workspace %s roll back a deleted transaction', memberRole => {
    expect(canRollbackIn({ kind: 'standard', memberRole })).toBe(true);
  });

  it.each(['member', 'viewer', 'accountant'])('does not offer it to a %s', memberRole => {
    expect(canRollbackIn({ kind: 'standard', memberRole })).toBe(false);
  });

  it("keeps a category's edit to the server's administrator", () => {
    expect(canRollbackIn({ kind: 'standard', memberRole: 'owner' }, categoryEdit)).toBe(false);
    auth.user = { role: 'admin' };
    expect(canRollbackIn({ kind: 'standard', memberRole: 'owner' }, categoryEdit)).toBe(true);
  });

  it('offers nothing inside a past version, even to its owner', () => {
    expect(canRollbackIn({ kind: 'version', memberRole: 'owner' })).toBe(false);
  });

  it('offers nothing without an open workspace', () => {
    expect(canRollbackIn(null)).toBe(false);
    expect(renderHook(() => useCanRollback()).result.current(deleted)).toBe(false);
  });
});
