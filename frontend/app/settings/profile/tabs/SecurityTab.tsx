'use client';

import Stack from '@mui/material/Stack';
import type React from 'react';
import { useState } from 'react';
import { Fingerprint, Lock, Mail, Shield, ShieldCheck } from '@/app/components/icons';
import { useIntlayer } from '@/app/i18n';
import { useUserFormat } from '@/app/lib/user-format-store';
import { EmailSection } from '@/app/settings/profile/components/EmailSection';
import { LogoutAllDialog } from '@/app/settings/profile/components/LogoutAllDialog';
import { PasskeysSection } from '@/app/settings/profile/components/PasskeysSection';
import { PasswordSection } from '@/app/settings/profile/components/PasswordSection';
import { SessionsSection } from '@/app/settings/profile/components/SessionsSection';
import { SetPasswordSection } from '@/app/settings/profile/components/SetPasswordSection';
import { SettingsAccordion } from '@/app/settings/profile/components/SettingsAccordion';
import { SingleSignOnSection } from '@/app/settings/profile/components/SingleSignOnSection';
import { TwoFactorSection } from '@/app/settings/profile/components/TwoFactorSection';
import { resolveOpenSection } from '@/app/settings/profile/helpers/settings-url-state';
import { useEmailForm } from '@/app/settings/profile/hooks/useEmailForm';
import { usePasskeys } from '@/app/settings/profile/hooks/usePasskeys';
import { usePasswordForm } from '@/app/settings/profile/hooks/usePasswordForm';
import { useSessions } from '@/app/settings/profile/hooks/useSessions';
import { useSetPassword } from '@/app/settings/profile/hooks/useSetPassword';
import { useSettingsText } from '@/app/settings/profile/hooks/useSettingsText';
import { useTwoFactor } from '@/app/settings/profile/hooks/useTwoFactor';

import type { SettingsTabProps } from './types';

export function SecurityTab({ section, user, setUser }: SettingsTabProps): React.JSX.Element {
  const { t, tx } = useSettingsText();
  const { preferences: formatPreferences } = useUserFormat();
  const isAuthenticated = !!user;
  const openSection = resolveOpenSection('security', section);

  const {
    email,
    setEmail,
    emailPassword,
    setEmailPassword,
    emailMessage,
    emailError,
    emailLoading,
    handleEmailSubmit,
  } = useEmailForm(user, {
    passwordRequired: t.validation.passwordRequiredForEmail.value,
    errorFallback: t.emailCard.errorFallback.value,
    sent: t.emailCard.linkSent.value,
    noMailServer: t.emailCard.noMailServer.value,
    mailFailed: t.emailCard.mailFailed.value,
  });

  const {
    passwords,
    setPasswords,
    passwordMessage,
    passwordError,
    passwordLoading,
    handlePasswordSubmit,
  } = usePasswordForm({
    mismatch: t.validation.passwordMismatch.value,
    confirmSubmit: tx(['passwordCard', 'confirmSubmit']),
    successFallback: t.passwordCard.successFallback.value,
    errorFallback: t.passwordCard.errorFallback.value,
  });

  // An account made by single sign-on has no password until it sets one here.
  const setPassword = useSetPassword(next => setUser({ ...user, ...next }), {
    errorFallback: t.passwordCard.errorFallback.value,
  });
  const choosesFirstPassword = user.passwordSet === false || setPassword.done;

  const twoFactor = useTwoFactor(isAuthenticated, {
    loadError: tx(['securityCard', 'loadError']),
    enabledMessage: tx(['securityCard', 'enabledMessage']),
    disabledMessage: tx(['securityCard', 'disabledMessage']),
    errorFallback: tx(['securityCard', 'errorFallback']),
  });

  const passkeyText = useIntlayer('settingsPasskeysSection');
  const passkeys = usePasskeys(isAuthenticated, {
    added: passkeyText.messages.added.value,
    renamed: passkeyText.messages.renamed.value,
    removed: passkeyText.messages.removed.value,
    dismissed: passkeyText.messages.dismissed.value,
    errorFallback: passkeyText.messages.errorFallback.value,
  });

  const {
    sessions,
    sessionsLoading,
    sessionsError,
    sessionsMessage,
    logoutSessionLoadingId,
    handleLogoutSession,
    handleLogoutAll,
    logoutAllConfirmed,
    logoutAllRemovingPasskeys,
  } = useSessions(isAuthenticated, {
    loadError: tx(['sessionsCard', 'sessionsLoadError']),
    logoutAllConfirm: tx(['sessionsCard', 'logoutAllConfirm']),
    logoutCurrentConfirm: tx(['sessionsCard', 'logoutCurrentConfirm']),
    logoutSessionConfirm: tx(['sessionsCard', 'logoutSessionConfirm']),
    sessionLogoutSuccess: tx(['sessionsCard', 'sessionLogoutSuccess']),
    sessionLogoutError: tx(['sessionsCard', 'sessionLogoutError']),
  });

  // With passkeys, the confirmation lists them (they outlive the logout); without, it stays a
  // plain confirm. While the list is still loading the dialog opens too, and fills in.
  const [logoutAllOpen, setLogoutAllOpen] = useState(false);
  const confirmLogoutAll =
    passkeys.loading || passkeys.passkeys.length > 0
      ? async () => setLogoutAllOpen(true)
      : handleLogoutAll;

  return (
    <Stack spacing={2}>
      <SettingsAccordion
        id="email"
        title={t.emailCard.title.value}
        icon={Mail}
        defaultExpanded={openSection === 'email'}
      >
        <EmailSection
          t={t}
          email={email}
          setEmail={setEmail}
          emailPassword={emailPassword}
          setEmailPassword={setEmailPassword}
          emailMessage={emailMessage}
          emailError={emailError}
          emailLoading={emailLoading}
          handleEmailSubmit={handleEmailSubmit}
        />
      </SettingsAccordion>

      <SettingsAccordion
        id="password"
        title={t.passwordCard.title.value}
        icon={Lock}
        defaultExpanded={openSection === 'password'}
      >
        {choosesFirstPassword ? (
          <SetPasswordSection tx={tx} setPassword={setPassword} />
        ) : (
          <PasswordSection
            t={t}
            tx={tx}
            passwordMessage={passwordMessage}
            passwordError={passwordError}
            passwordLoading={passwordLoading}
            passwords={passwords}
            setPasswords={setPasswords}
            handlePasswordSubmit={handlePasswordSubmit}
          />
        )}
      </SettingsAccordion>

      <SettingsAccordion
        id="two-factor"
        title={tx(['securityCard', 'title'])}
        description={tx(['securityCard', 'description'])}
        icon={ShieldCheck}
        defaultExpanded={openSection === 'two-factor'}
      >
        <TwoFactorSection
          tx={tx}
          twoFactor={twoFactor}
          email={user.email}
          formatPreferences={formatPreferences}
        />
      </SettingsAccordion>

      <SingleSignOnSection
        openSection={openSection}
        formatPreferences={formatPreferences}
        timeZone={user?.timeZone}
        tx={tx}
      />

      <SettingsAccordion
        id="passkeys"
        title={passkeyText.title.value}
        description={passkeyText.description.value}
        icon={Fingerprint}
        defaultExpanded={openSection === 'passkeys'}
      >
        <PasskeysSection
          tx={tx}
          passkeys={passkeys}
          formatPreferences={formatPreferences}
          timeZone={user?.timeZone}
        />
      </SettingsAccordion>

      <SettingsAccordion
        id="sessions"
        title={t.sessionsCard.title.value}
        description={t.sessionsCard.logoutAllHelp.value}
        icon={Shield}
        defaultExpanded={openSection === 'sessions'}
      >
        <SessionsSection
          t={t}
          tx={tx}
          sessionsMessage={sessionsMessage}
          sessionsError={sessionsError}
          sessionsLoading={sessionsLoading}
          sessions={sessions}
          userLastLogin={user?.lastLogin}
          logoutSessionLoadingId={logoutSessionLoadingId}
          handleLogoutSession={handleLogoutSession}
          handleLogoutAll={confirmLogoutAll}
          formatPreferences={formatPreferences}
          timeZone={user?.timeZone}
        />
      </SettingsAccordion>
      {logoutAllOpen ? (
        <LogoutAllDialog
          passkeys={passkeys.passkeys}
          zone={{ timeZone: user?.timeZone }}
          tx={tx}
          onClose={() => setLogoutAllOpen(false)}
          onLogoutAll={logoutAllConfirmed}
          onLogoutAllRemoving={logoutAllRemovingPasskeys}
        />
      ) : null}
    </Stack>
  );
}
