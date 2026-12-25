'use client';

import { useContext } from 'react';
import { WorkspaceDataContext } from '@/app/contexts/WorkspaceContext';
import type { AuditEvent } from '@/lib/api/audit';

/** Whether this person may roll back that entry of the activity log. */
export type CanRollback = (event: AuditEvent) => boolean;

/**
 * Which entries of the open workspace's activity log this person may roll
 * back: the API works it out per entry (`canRollBack`, #1774) by the rules the
 * rollback applies, so the button shows exactly where pressing it works.
 * Nobody rolls back inside a past version, which is read-only.
 */
export function useCanRollback(): CanRollback {
  // Read directly: outside a provider (isolated tests) the context is undefined.
  const workspace = useContext(WorkspaceDataContext)?.currentWorkspace;
  const open = Boolean(workspace) && workspace?.kind !== 'version';
  return event => open && event.canRollBack === true;
}
