'use client';

import { useState } from 'react';
import type { User } from '@/app/hooks/useAuth';
import apiClient from '@/app/lib/api';
import { type ContractInput, checkContract } from '@/app/lib/query-fn-schema';
import type { DateFormatPreference } from '@/app/lib/user-format';
import { notifyUserFormatChanged } from '@/app/lib/user-format-store';
import { getApiErrorMessage } from '@/app/settings/profile/profileHelpers';

export type UseProfileFormMessages = {
  successFallback: string;
  errorFallback: string;
  /** A name of spaces only: the server refuses it as no name. */
  nameRequired: string;
};

type ProfileValues = {
  name: string;
  timeZone: string;
  dateFormat: DateFormatPreference;
  firstDayOfWeek: number | null;
};

export type UseProfileFormReturn = {
  profileName: string;
  setProfileName: (value: string) => void;
  profileTimeZone: string;
  setProfileTimeZone: (value: string) => void;
  profileDateFormat: DateFormatPreference;
  setProfileDateFormat: (value: DateFormatPreference) => void;
  profileFirstDayOfWeek: number | null;
  setProfileFirstDayOfWeek: (value: number | null) => void;
  profileMessage: string | null;
  setProfileMessage: (value: string | null) => void;
  profileError: string | null;
  setProfileError: (value: string | null) => void;
  profileLoading: boolean;
  hasProfileChanges: boolean;
  handleProfileSubmit: (event: React.FormEvent) => Promise<void>;
};

export function useProfileForm(
  user: User | null | undefined,
  setUser: (user: User) => void,
  messages: UseProfileFormMessages,
): UseProfileFormReturn {
  // Only what the person edited: the rest is read from `user`, so saving another
  // setting (which replaces `user`) cannot overwrite an unsaved edit.
  const [edits, setEdits] = useState<Partial<ProfileValues>>({});
  const [profileMessage, setProfileMessage] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  const stored: ProfileValues = {
    name: user?.name ?? '',
    timeZone: user?.timeZone ?? '',
    dateFormat: user?.dateFormat ?? 'auto',
    firstDayOfWeek: user?.firstDayOfWeek ?? null,
  };
  const {
    name: profileName,
    timeZone: profileTimeZone,
    dateFormat: profileDateFormat,
    firstDayOfWeek: profileFirstDayOfWeek,
  } = { ...stored, ...edits };
  const edit = (change: Partial<ProfileValues>) => setEdits(prev => ({ ...prev, ...change }));

  const hasProfileChanges =
    profileName.trim() !== stored.name.trim() ||
    profileTimeZone !== stored.timeZone ||
    profileDateFormat !== stored.dateFormat ||
    profileFirstDayOfWeek !== stored.firstDayOfWeek;

  const handleProfileSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setProfileMessage(null);
    setProfileError(null);

    const normalizedName = profileName.trim();
    if (!hasProfileChanges) return;
    if (!normalizedName) {
      setProfileError(messages.nameRequired);
      return;
    }

    await (async () => {
      setProfileLoading(true);
      const response = await apiClient.patch('/users/me/preferences', {
        name: normalizedName,
        timeZone: profileTimeZone ? profileTimeZone : null,
        dateFormat: profileDateFormat,
        firstDayOfWeek: profileFirstDayOfWeek,
      } satisfies ContractInput<'UpdateMyPreferencesBody'>);
      const { user: responseUser } = await checkContract(
        'UserUpdateResponse',
        response.data,
        '/users/me/preferences',
      );

      const nextUser = responseUser
        ? { ...(user || {}), ...responseUser }
        : user
          ? {
              ...user,
              name: normalizedName,
              timeZone: profileTimeZone || null,
              dateFormat: profileDateFormat,
              firstDayOfWeek: profileFirstDayOfWeek,
            }
          : null;

      if (nextUser) {
        setUser(nextUser as User);
        // Edits made while the save was on its way are not saved yet: keep them.
        setEdits(current => (current === edits ? {} : current));
        localStorage.setItem('user', JSON.stringify(nextUser));
        notifyUserFormatChanged();
      }

      setProfileMessage(messages.successFallback);
    })()
      .catch(async (error: unknown) => {
        setProfileError(getApiErrorMessage(error, messages.errorFallback));
      })
      .finally(async () => {
        setProfileLoading(false);
      });
  };

  return {
    profileName,
    setProfileName: name => edit({ name }),
    profileTimeZone,
    setProfileTimeZone: timeZone => edit({ timeZone }),
    profileDateFormat,
    setProfileDateFormat: dateFormat => edit({ dateFormat }),
    profileFirstDayOfWeek,
    setProfileFirstDayOfWeek: firstDayOfWeek => edit({ firstDayOfWeek }),
    profileMessage,
    setProfileMessage,
    profileError,
    setProfileError,
    profileLoading,
    hasProfileChanges,
    handleProfileSubmit,
  };
}
