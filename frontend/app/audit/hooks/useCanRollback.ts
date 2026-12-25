'use client';

import { useContext } from 'react';
import { WorkspaceDataContext } from '@/app/contexts/WorkspaceContext';

/**
 * Whether this person may roll back entries of the open workspace's activity
 * log, as the API decides it (#1774): its owner and admins, by the role they
 * hold in it rather than the server-wide one, and nobody inside a past
 * version, which is read-only.
 */
export function useCanRollback(): boolean {
  // Read directly: outside a provider (isolated tests) the context is undefined.
  const workspace = useContext(WorkspaceDataContext)?.currentWorkspace;
  if (!workspace || workspace.kind === 'version') return false;
  return workspace.memberRole === 'owner' || workspace.memberRole === 'admin';
}
