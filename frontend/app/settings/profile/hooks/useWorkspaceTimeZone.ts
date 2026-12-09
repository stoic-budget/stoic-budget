'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { useWorkspace } from '@/app/contexts/WorkspaceContext';
import apiClient from '@/app/lib/api';
import type { ContractInput } from '@/app/lib/query-fn-schema';
import { getApiErrorMessage } from '@/app/settings/profile/profileHelpers';

export type UseWorkspaceTimeZoneReturn = {
  /** The zone saved on the workspace; empty while it follows its owner's. */
  zone: string;
  /** Owners and admins change it; everybody else only reads it. */
  canEdit: boolean;
  saving: boolean;
  error: string | null;
  saved: boolean;
  /** An empty zone clears the setting, so the owner's zone applies again. */
  save: (zone: string) => Promise<void>;
};

/**
 * Reads and saves the zone the workspace cuts its days in. A change moves "today" and the day a
 * rate is taken from everywhere, so everything cached is read again after it.
 */
export function useWorkspaceTimeZone(saveErrorText: string): UseWorkspaceTimeZoneReturn {
  const { currentWorkspace, refreshWorkspaces } = useWorkspace();
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const workspaceId = currentWorkspace?.id;
  const stored = currentWorkspace?.settings?.timeZone;
  const zone = typeof stored === 'string' ? stored : '';
  const canEdit =
    currentWorkspace?.memberRole === undefined ||
    currentWorkspace.memberRole === 'owner' ||
    currentWorkspace.memberRole === 'admin';

  const save = useCallback(
    async (next: string) => {
      if (!workspaceId) return;
      setSaving(true);
      setError(null);
      setSaved(false);
      try {
        await apiClient.patch(`/workspaces/${workspaceId}`, {
          timeZone: next || null,
        } satisfies ContractInput<'UpdateWorkspaceBody'>);
        setSaved(true);
        await Promise.all([queryClient.invalidateQueries(), refreshWorkspaces()]);
      } catch (err: unknown) {
        setError(getApiErrorMessage(err, saveErrorText));
      } finally {
        setSaving(false);
      }
    },
    [workspaceId, queryClient, refreshWorkspaces, saveErrorText],
  );

  return { zone, canEdit, saving, error, saved, save };
}
