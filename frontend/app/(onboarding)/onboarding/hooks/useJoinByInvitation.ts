'use client';

import { useCallback, useState } from 'react';
import { useAuth } from '@/app/hooks/useAuth';
import apiClient from '@/app/lib/api';
import { getApiErrorMessage } from '@/app/lib/api-error';
import { DEFAULT_APP_ROUTE } from '@/app/lib/default-app-route';
import { writeOpenWorkspaceId } from '@/app/lib/open-workspace';
import { type ContractInput, checkContract } from '@/app/lib/query-fn-schema';
import { invitationTokenFrom } from '../lib/invitation-token';
import type { SupportedLocale } from '../useOnboardingWizard';

interface Messages {
  invalid: string;
  failed: string;
}

/**
 * Joins the workspace an invitation link points to, in place of creating one:
 * accepts the invitation (the token stays the only key, the server still checks
 * the invited address), marks onboarding done and opens the app in that workspace.
 */
export function useJoinByInvitation(
  answers: { locale: SupportedLocale; timeZone: string | null },
  messages: Messages,
) {
  const { user } = useAuth();
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState('');

  const join = useCallback(
    async (pasted: string) => {
      const token = invitationTokenFrom(pasted);
      if (!token) {
        setError(messages.invalid);
        return;
      }
      setJoining(true);
      setError('');
      try {
        const accepted = await apiClient.post(`/workspaces/invitations/${token}/accept`);
        const { workspaceId } = await checkContract(
          'InvitationAccepted',
          accepted.data,
          '/workspaces/invitations/:token/accept',
        );
        writeOpenWorkspaceId(workspaceId);
        const completed = await apiClient.patch(
          '/users/me/onboarding',
          {
            locale: answers.locale,
            timeZone: answers.timeZone || null,
          } satisfies ContractInput<'CompleteOnboardingBody'>,
          { headers: { 'X-Workspace-Id': workspaceId } },
        );
        const { user: saved } = await checkContract(
          'UserUpdateResponse',
          completed.data,
          '/users/me/onboarding',
        );
        localStorage.setItem('user', JSON.stringify({ ...(user ?? {}), ...saved, workspaceId }));
        window.location.href = DEFAULT_APP_ROUTE;
      } catch (err) {
        setError(getApiErrorMessage(err, messages.failed));
        setJoining(false);
      }
    },
    [answers.locale, answers.timeZone, messages.failed, messages.invalid, user],
  );

  return { join, joining, error };
}
