// @vitest-environment jsdom
import { act, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/app/contexts/AuthContext';
import { currentUser } from '@/app/test/fixtures/contracts';

const nav = vi.hoisted(() => ({ pathname: '/settings/profile', push: vi.fn(), replace: vi.fn() }));
const api = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('next/navigation', () => {
  const router = { push: nav.push, replace: nav.replace };
  return {
    useRouter: () => router,
    usePathname: () => nav.pathname,
    useSearchParams: () => new URLSearchParams(),
  };
});
vi.mock('@/app/lib/api', () => ({ __esModule: true, default: { get: api.get } }));

import { useRedirectIfSignedIn } from './useRedirectIfSignedIn';

type Heading = { nextPath: string | null; inviteToken: string | null };

function LoginLike({ heading }: { heading: Heading }) {
  useRedirectIfSignedIn(heading);
  return <div>login form</div>;
}

function Page({ path, heading }: { path: string; heading: Heading }) {
  return path === '/login' ? <LoginLike heading={heading} /> : <div>app</div>;
}

const ONBOARDED = currentUser({ onboardingCompletedAt: '2026-01-01T00:00:00.000Z' });

/**
 * #1786 review: Sessions "log out" and the invite's "log in with another account"
 * end the session on the server (which clears the cookies), then push /login.
 * The real AuthProvider still holds the user for that render; the hook must
 * not send the person back into the app or to the invitation.
 */
describe('useRedirectIfSignedIn right after a server-side sign-out', () => {
  afterEach(() => {
    document.cookie = 'csrf_token=; Max-Age=0; path=/';
    nav.replace.mockReset();
    api.get.mockReset();
  });

  it.each([
    ['Sessions log out', '/settings/profile', { nextPath: null, inviteToken: null }],
    ['invite: log in with another account', '/invite/tok-1', { nextPath: '/invite/tok-1', inviteToken: 'tok-1' }],
  ])('%s lands on the login form', async (_caller, from, heading) => {
    nav.pathname = from;
    document.cookie = 'csrf_token=csrf-1; path=/';
    api.get.mockResolvedValue({ data: ONBOARDED });
    const view = render(
      <AuthProvider>
        <Page path={from} heading={heading} />
      </AuthProvider>,
    );
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/auth/me'));
    await act(async () => {
      await Promise.resolve();
    });

    // The server's logout answer cleared the cookies; then router.push('/login').
    document.cookie = 'csrf_token=; Max-Age=0; path=/';
    nav.pathname = '/login';
    await act(async () => {
      view.rerender(
        <AuthProvider>
          <Page path="/login" heading={heading} />
        </AuthProvider>,
      );
    });

    expect(nav.replace).not.toHaveBeenCalled();
    expect(view.getByText('login form')).toBeTruthy();
  });
});
