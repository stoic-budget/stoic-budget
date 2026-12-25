'use client';

import { useContext } from 'react';
import { WorkspaceDataContext } from '@/app/contexts/WorkspaceContext';
import type { AuditEvent } from '@/lib/api/audit';

/** Whether this person may roll back that entry of the activity log. */
export type CanRollback = (event: Pick<AuditEvent, 'entityType'>) => boolean;

/**
 * Which entries of the open workspace's activity log this person may roll
 * back, as the API decides it (#1774): its owner every entry, its admins every
 * entry but a change to the workspace itself, by the role they hold in it
 * rather than the server-wide one; nobody inside a past version, which is read-only.
 */
export function useCanRollback(): CanRollback {
  // Read directly: outside a provider (isolated tests) the context is undefined.
  const workspace = useContext(WorkspaceDataContext)?.currentWorkspace;
  const role = workspace && workspace.kind !== 'version' ? workspace.memberRole : undefined;
  return event => role === 'owner' || (role === 'admin' && event.entityType !== 'workspace');
}
