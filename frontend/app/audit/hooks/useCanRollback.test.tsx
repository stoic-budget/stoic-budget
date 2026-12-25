import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { type Workspace, WorkspaceDataContext } from '@/app/contexts/WorkspaceContext';
import type { AuditEvent } from '@/lib/api/audit';
import { useCanRollback } from './useCanRollback';

const deleted = {
  entityType: 'transaction',
  entityId: 'transaction-1',
  workspaceId: 'workspace-1',
  action: 'delete',
  diff: null,
  meta: null,
  canRollBack: true,
} as unknown as AuditEvent;
const refused = { ...deleted, canRollBack: false } as AuditEvent;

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
  it('offers what the API says this person may roll back', () => {
    expect(canRollbackIn({ kind: 'standard', memberRole: 'admin' })).toBe(true);
  });

  it('offers nothing the API refuses', () => {
    expect(canRollbackIn({ kind: 'standard', memberRole: 'owner' }, refused)).toBe(false);
    const unmarked = { ...deleted, canRollBack: undefined } as AuditEvent;
    expect(canRollbackIn({ kind: 'standard', memberRole: 'owner' }, unmarked)).toBe(false);
  });

  it('offers nothing inside a past version, even to its owner', () => {
    expect(canRollbackIn({ kind: 'version', memberRole: 'owner' })).toBe(false);
  });

  it('offers nothing without an open workspace', () => {
    expect(canRollbackIn(null)).toBe(false);
    expect(renderHook(() => useCanRollback()).result.current(deleted)).toBe(false);
  });
});
