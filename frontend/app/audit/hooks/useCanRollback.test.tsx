import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { type Workspace, WorkspaceDataContext } from '@/app/contexts/WorkspaceContext';
import { useCanRollback } from './useCanRollback';

const canRollbackIn = (workspace: Partial<Workspace> | null) => {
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
  return renderHook(() => useCanRollback(), { wrapper }).result.current;
};

describe('useCanRollback (#1774)', () => {
  it.each(['owner', 'admin'])('lets the workspace %s roll back', memberRole => {
    expect(canRollbackIn({ kind: 'standard', memberRole })).toBe(true);
  });

  it.each(['member', 'viewer', 'accountant'])('does not offer it to a %s', memberRole => {
    expect(canRollbackIn({ kind: 'standard', memberRole })).toBe(false);
  });

  it('offers nothing inside a past version, even to its owner', () => {
    expect(canRollbackIn({ kind: 'version', memberRole: 'owner' })).toBe(false);
  });

  it('offers nothing without an open workspace', () => {
    expect(canRollbackIn(null)).toBe(false);
    expect(renderHook(() => useCanRollback()).result.current).toBe(false);
  });
});
