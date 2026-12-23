'use client';

import { Box, Button, IconButton, InputAdornment, TextField, Typography } from '@mui/material';
import CircularProgress from '@mui/material/CircularProgress';
import NextLink from 'next/link';
import { useSearchParams } from 'next/navigation';
import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { AuthLanguageSwitcher } from '@/app/components/AuthLanguageSwitcher';
import { BrandLockup } from '@/app/components/BrandLockup';
import { Eye, EyeOff } from '@/app/components/icons';
import { Checkbox } from '@/app/components/ui/checkbox';
import { useDemoStatus } from '@/app/hooks/useDemoStatus';
import { useRegistrationStatus } from '@/app/hooks/useRegistrationStatus';
import { useIntlayer } from '@/app/i18n';
import apiClient from '@/app/lib/api';
import { getApiErrorMessage } from '@/app/lib/api-error';
import type { AuthUser, PasskeyRequestOptions } from '@/app/lib/contracts';
import { type ContractInput, checkContract } from '@/app/lib/query-fn-schema';
import { safeInternalPath } from '@/app/lib/safe-path';
import { getPasskey, isPasskeyPromptDismissed } from '@/app/lib/webauthn';
import { AuthHero } from '../AuthHero';
import AuthLayout from '../AuthLayout';
import { AccountDeletedNote } from './AccountDeletedNote';
import { completeSignIn } from './complete-sign-in';
import { usePasskeySignIn } from './hooks/usePasskeySignIn';
import { useRememberMe } from './hooks/useRememberMe';
import { OidcCompletion } from './OidcCompletion';
import { OidcSignInButton } from './OidcSignInButton';
import { PasskeyButton } from './PasskeyButton';

type SecondFactor = Pick<ContractInput<'LoginBody'>, 'twoFactorCode' | 'twoFactorPasskey'>;

function extractInviteTokenFromNext(nextPath: string | null): string | null {
  if (!nextPath) {
    return null;
  }
  try {
    const url = new URL(nextPath, 'http://localhost');
    const segments = url.pathname.split('/').filter(Boolean);
    if (segments[0] !== 'invite') {
      return null;
    }
    return segments[1] || null;
  } catch {
    const pathOnly = nextPath.split('?')[0]?.split('#')[0] || '';
    const segments = pathOnly.split('/').filter(Boolean);
    if (segments[0] !== 'invite') {
      return null;
    }
    return segments[1] || null;
  }
}

function LoginPageContent(): React.JSX.Element {
  const searchParams = useSearchParams();
  const nextPath = safeInternalPath(searchParams.get('next'));
  const inviteTokenFromNext = extractInviteTokenFromNext(nextPath);
  const inviteToken = searchParams.get('invite') || inviteTokenFromNext;
  const t = useIntlayer('loginPage');
  const { open: registrationOpen } = useRegistrationStatus();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [twoFactorRequired, setTwoFactorRequired] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const demo = useDemoStatus();
  const prefillEmail = useCallback((saved: string) => setEmail(current => current || saved), []);
  const { rememberMe, setRememberMe, saveEmail } = useRememberMe(prefillEmail);

  // A demo server offers its shared account: filled in, one click to sign in.
  useEffect(() => {
    const account = demo?.account;
    if (account) {
      setEmail(current => current || account.email);
      setPassword(current => current || account.password);
    }
  }, [demo]);

  // The passkey challenge the password step returned; spent by any answer.
  const [passkeyOptions, setPasskeyOptions] = useState<PasskeyRequestOptions | null>(null);
  const [hasPasskey, setHasPasskey] = useState(false);
  const passkeySignIn = usePasskeySignIn();
  const destination = { inviteToken, nextPath };

  /** Runs one sign-in attempt with the shared spinner and error line. */
  const attempt = async (action: () => Promise<void>): Promise<void> => {
    setError('');
    setLoading(true);
    await action()
      .catch(async (error: unknown) => {
        setError(
          isPasskeyPromptDismissed(error)
            ? t.passkeyDismissed.value
            : getApiErrorMessage(error, t.loginFailed.value),
        );
      })
      .finally(async () => {
        setLoading(false);
      });
  };

  const finish = (user: AuthUser) => {
    saveEmail(user.email);
    completeSignIn(user, destination);
  };

  /** The password login, with a second factor when the first answer asked for one. */
  const login = async (secondFactor: SecondFactor) => {
    const response = await apiClient.post('/auth/login', {
      email,
      password,
      rememberMe,
      ...secondFactor,
    } satisfies ContractInput<'LoginBody'>);
    const result = await checkContract('LoginResponse', response.data, '/auth/login');
    // Password was right, but the account also needs a second factor.
    if ('twoFactorRequired' in result) {
      setTwoFactorRequired(true);
      setPasskeyOptions(result.passkeyOptions ?? null);
      setHasPasskey(Boolean(result.passkeyOptions));
      return result.passkeyOptions ?? null;
    }
    finish(result.user);
    return null;
  };

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    await attempt(async () => {
      await login(twoFactorCode ? { twoFactorCode: twoFactorCode.trim() } : {});
    });
  };

  const answerWithPasskey = () =>
    attempt(async () => {
      // After a failed try the old challenge is spent: the password step issues a new one.
      const options = passkeyOptions ?? (await login({}));
      setPasskeyOptions(null);
      if (options) {
        await login({ twoFactorPasskey: await getPasskey(options) });
      }
    });

  const signInWithPasskey = () =>
    attempt(async () => {
      finish(await passkeySignIn.signIn(rememberMe));
    });

  // The name is the logo on the left; the right half only says what it is for.
  const sideContent = <AuthHero />;
  const registerHref = nextPath
    ? `/register?next=${encodeURIComponent(nextPath)}${
        inviteToken ? `&invite=${encodeURIComponent(inviteToken)}` : ''
      }`
    : '/register';

  return (
    <AuthLayout sideContent={sideContent} topRightAction={<AuthLanguageSwitcher />}>
      {/* The product's own mark, not an emoji: it swaps for dark mode by itself. */}
      <BrandLockup className="seneca-auth-logo" />

      <Typography component="h1" className="seneca-auth-title">
        {t.submit}
      </Typography>

      <AccountDeletedNote />
      {searchParams.get('oidc') === 'complete' ? (
        <OidcCompletion nextPath={nextPath} inviteToken={inviteToken} />
      ) : (
        <Box
          component="form"
          method="post"
          onSubmit={handleSubmit}
          className="seneca-auth-form"
          sx={{ width: '100%' }}
        >
          <div className="seneca-auth-field">
            <label htmlFor="email" className="seneca-auth-field__label">
              {t.emailLabel}
            </label>
            <TextField
              required
              fullWidth
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              autoFocus
              value={email}
              onChange={e => setEmail(e.target.value)}
              error={Boolean(error)}
              slotProps={{ htmlInput: { 'aria-describedby': error ? 'login-error' : undefined } }}
            />
          </div>
          <div className="seneca-auth-field">
            <div className="seneca-auth-field__head">
              <label htmlFor="password" className="seneca-auth-field__label">
                {t.passwordLabel}
              </label>
              {demo?.enabled ? null : (
                <NextLink href="/forgot-password" className="seneca-auth-link">
                  {t.forgotPassword}
                </NextLink>
              )}
            </div>
            <TextField
              required
              fullWidth
              name="password"
              type={showPassword ? 'text' : 'password'}
              id="password"
              autoComplete="current-password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              error={Boolean(error)}
              slotProps={{
                htmlInput: { 'aria-describedby': error ? 'login-error' : undefined },
                input: {
                  endAdornment: (
                    <InputAdornment position="end">
                      <IconButton
                        edge="end"
                        size="small"
                        aria-label={(showPassword ? t.hidePassword : t.showPassword).value}
                        aria-pressed={showPassword}
                        onClick={() => setShowPassword(prev => !prev)}
                      >
                        {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                      </IconButton>
                    </InputAdornment>
                  ),
                },
              }}
            />
            {error && !twoFactorRequired ? (
              <p id="login-error" role="alert" className="seneca-auth-error">
                {error}
              </p>
            ) : null}
          </div>
          {twoFactorRequired && (
            <div className="seneca-auth-field">
              <label htmlFor="twoFactorCode" className="seneca-auth-field__label">
                {t.twoFactorLabel}
              </label>
              <TextField
                required
                fullWidth
                id="twoFactorCode"
                name="twoFactorCode"
                autoComplete="one-time-code"
                autoFocus
                value={twoFactorCode}
                onChange={e => setTwoFactorCode(e.target.value)}
                error={Boolean(error)}
              />
              {error ? (
                <p id="login-error" role="alert" className="seneca-auth-error">
                  {error}
                </p>
              ) : (
                <p className="seneca-auth-field__hint">{t.twoFactorHint}</p>
              )}
            </div>
          )}
          <Checkbox
            className="seneca-auth-remember"
            label={t.rememberMe}
            checked={rememberMe}
            onCheckedChange={setRememberMe}
          />
          <Button
            type="submit"
            fullWidth
            variant="contained"
            size="large"
            className="seneca-auth-submit"
            disabled={loading}
          >
            {loading ? <CircularProgress size={24} color="inherit" /> : t.submit}
          </Button>
          {twoFactorRequired && hasPasskey && passkeySignIn.supported ? (
            <PasskeyButton
              label={t.usePasskey.value}
              disabled={loading}
              onClick={answerWithPasskey}
            />
          ) : null}
          {!twoFactorRequired && passkeySignIn.supported ? (
            <>
              <div className="seneca-auth-divider" aria-hidden="true">
                {t.orDivider}
              </div>
              <PasskeyButton
                label={t.passkeySignIn.value}
                disabled={loading}
                onClick={signInWithPasskey}
              />
            </>
          ) : null}
          <OidcSignInButton nextPath={nextPath} />
          {registrationOpen !== false || inviteToken ? (
            <p className="seneca-auth-footnote">
              {t.noAccountPrompt}{' '}
              <NextLink href={registerHref} className="seneca-auth-link seneca-auth-link--accent">
                {t.signUp}
              </NextLink>
            </p>
          ) : null}
        </Box>
      )}
    </AuthLayout>
  );
}

export default function LoginPage(): React.JSX.Element {
  return (
    <Suspense fallback={null}>
      <LoginPageContent />
    </Suspense>
  );
}
