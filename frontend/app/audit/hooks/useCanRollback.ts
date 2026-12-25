'use client';

import { useContext } from 'react';
import { useSelfMemberId } from '@/app/components/transactions/hooks/useWorkspaceMembers';
import { WorkspaceDataContext } from '@/app/contexts/WorkspaceContext';
import { useAuth } from '@/app/hooks/useAuth';
import type { AuditEvent } from '@/lib/api/audit';
import { canRollBackEntry } from '../helpers/rollback-scope';

/** Whether this person may roll back that entry of the activity log. */
export type CanRollback = (event: AuditEvent) => boolean;

/**
 * Which entries of the open workspace's activity log this person may roll
 * back, as the API decides it (`canRollBackEntry`, #1774), by the role they
 * hold in the workspace; nobody inside a past version, which is read-only.
 */
export function useCanRollback(): CanRollback {
  const { user } = useAuth();
  // Read directly: outside a provider (isolated tests) the context is undefined.
  const workspace = useContext(WorkspaceDataContext)?.currentWorkspace;
  const role = workspace && workspace.kind !== 'version' ? workspace.memberRole : undefined;
  const serverAdmin = user?.role === 'admin';
  const selfMemberId = useSelfMemberId();
  return event => canRollBackEntry(event, { role, serverAdmin, selfMemberId });
}
