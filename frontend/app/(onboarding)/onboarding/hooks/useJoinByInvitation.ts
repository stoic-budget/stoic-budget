'use client';

import { useCallback, useState } from 'react';
import { useAuth } from '@/app/hooks/useAuth';
import apiClient from '@/app/lib/api';
import { getApiErrorMessage } from '@/app/lib/api-error';
import { DEFAULT_APP_ROUTE } from '@/app/lib/default-app-route';
import { writeOpenWorkspaceId } from '@/app/lib/open-workspace';
import { type ContractInput, checkContract } from '@/app/lib/query-fn-schema';
import type { DateFormatPreference } from '@/app/lib/user-format';
import { saveWorkspaceLocale } from '@/app/lib/workspace-locale-api';
import { invitationTokenFrom } from '../lib/invitation-token';
import type { SupportedLocale } from '../useOnboardingWizard';

/** What the first onboarding step asked, which joining keeps as finishing onboarding would. */
export interface JoinAnswers {
  locale: SupportedLocale;
  timeZone: string | null;
  dateFormat: DateFormatPreference;
  firstDayOfWeek: number | null;
}

interface Messages {
  invalid: string;
  failed: string;
}

/**
 * Joins the workspace an invitation link points to, in place of creating one:
 * accepts the invitation (the token stays the only key, the server still checks
 * the invited address), makes it the workspace to open, saves the date format and
 * first day of the week picked on the same step, marks onboarding done and opens
 * the app there. Pressing Join again after a failure is safe: accepting twice
 * adds no second membership.
 */
export function useJoinByInvitation(answers: JoinAnswers, messages: Messages) {
  const { user } = useAuth();
  const { locale, timeZone, dateFormat, firstDayOfWeek } = answers;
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
        // The server remembers the joined workspace as the one to open next, on every device.
        await apiClient.post(`/workspaces/${workspaceId}/switch`);
        await saveWorkspaceLocale(workspaceId, locale);
        await apiClient.patch('/users/me/preferences', {
          dateFormat,
          firstDayOfWeek,
        } satisfies ContractInput<'UpdateMyPreferencesBody'>);
        const completed = await apiClient.patch('/users/me/onboarding', {
          locale,
          ...(timeZone ? { timeZone } : {}),
        } satisfies ContractInput<'CompleteOnboardingBody'>);
        const { user: saved } = await checkContract(
          'UserUpdateResponse',
          completed.data,
          '/users/me/onboarding',
        );
        writeOpenWorkspaceId(workspaceId);
        localStorage.setItem('user', JSON.stringify({ ...(user ?? {}), ...saved, workspaceId }));
        window.location.href = DEFAULT_APP_ROUTE;
      } catch (err) {
        setError(getApiErrorMessage(err, messages.failed));
        setJoining(false);
      }
    },
    [locale, timeZone, dateFormat, firstDayOfWeek, messages.failed, messages.invalid, user],
  );

  return { join, joining, error };
}
