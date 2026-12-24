'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { useAuth } from '@/app/hooks/useAuth';
import { hasSessionCookie } from '@/app/lib/csrf';
import { DEFAULT_APP_ROUTE } from '@/app/lib/default-app-route';

type Heading = { nextPath: string | null; inviteToken: string | null };

/** Where a signed-in person goes instead of a sign-in form: where they were heading. */
export function signedInDestination(
  user: { onboardingCompletedAt?: string | null },
  { nextPath, inviteToken }: Heading,
): string {
  if (nextPath) return nextPath;
  if (inviteToken) return `/invite/${encodeURIComponent(inviteToken)}`;
  return user.onboardingCompletedAt == null ? '/onboarding' : DEFAULT_APP_ROUTE;
}

/**
 * The login and sign-up forms are for signed-out visitors: a person who is
 * signed in is sent on into the app (#1786). Waits for the profile and needs
 * the session cookie, so an expired or just-ended session still sees the
 * form, and leaves a single sign-on return (`?oidc=complete`) to finish the
 * sign-in itself.
 */
export function useRedirectIfSignedIn({ nextPath, inviteToken }: Heading): void {
  const { user, loading } = useAuth();
  const router = useRouter();
  const skip = useSearchParams().get('oidc') === 'complete';

  useEffect(() => {
    // The cookie too: right after a sign-out the user may still be held in
    // memory for a render, and the person must reach the form.
    if (skip || loading || !user || !hasSessionCookie()) return;
    router.replace(signedInDestination(user, { nextPath, inviteToken }));
  }, [skip, loading, user, router, nextPath, inviteToken]);
}
