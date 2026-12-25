import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APP_ROUTE } from '@/app/lib/default-app-route';

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  auth: { user: null as null | { onboardingCompletedAt?: string | null }, loading: false },
  params: new URLSearchParams(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mocks.replace }),
  useSearchParams: () => mocks.params,
}));
vi.mock('@/app/hooks/useAuth', () => ({ useAuth: () => mocks.auth }));

import { useRedirectIfSignedIn } from './useRedirectIfSignedIn';

const ONBOARDED = { onboardingCompletedAt: '2026-01-01T00:00:00.000Z' };
const none = { nextPath: null, inviteToken: null };

describe('useRedirectIfSignedIn (#1786)', () => {
  beforeEach(() => {
    mocks.replace.mockReset();
    mocks.auth = { user: null, loading: false };
    mocks.params = new URLSearchParams();
    // The readable marker the server sets with the session cookies.
    document.cookie = 'csrf_token=csrf-1; path=/';
  });

  afterEach(() => {
    document.cookie = 'csrf_token=; Max-Age=0; path=/';
  });

  it('leaves a signed-out visitor on the form', () => {
    renderHook(() => useRedirectIfSignedIn(none));
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it('waits for the profile before deciding', () => {
    mocks.auth = { user: null, loading: true };
    renderHook(() => useRedirectIfSignedIn(none));
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it('sends a signed-in person into the app', () => {
    mocks.auth = { user: ONBOARDED, loading: false };
    renderHook(() => useRedirectIfSignedIn(none));
    expect(mocks.replace).toHaveBeenCalledWith(DEFAULT_APP_ROUTE);
  });

  it('goes where they were heading: the next page, else the invitation', () => {
    mocks.auth = { user: ONBOARDED, loading: false };
    renderHook(() => useRedirectIfSignedIn({ nextPath: '/budgets', inviteToken: 'tok-1' }));
    renderHook(() => useRedirectIfSignedIn({ nextPath: null, inviteToken: 'tok-1' }));
    expect(mocks.replace.mock.calls).toEqual([['/budgets'], ['/invite/tok-1']]);
  });

  it('sends someone who has not finished onboarding there', () => {
    mocks.auth = { user: { onboardingCompletedAt: null }, loading: false };
    renderHook(() => useRedirectIfSignedIn(none));
    expect(mocks.replace).toHaveBeenCalledWith('/onboarding');
  });

  it('lets a single sign-on return finish its own sign-in', () => {
    mocks.auth = { user: ONBOARDED, loading: false };
    mocks.params = new URLSearchParams('oidc=complete');
    renderHook(() => useRedirectIfSignedIn(none));
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it('shows the form right after a sign-out, while the user is still held in memory', () => {
    mocks.auth = { user: ONBOARDED, loading: false };
    document.cookie = 'csrf_token=; Max-Age=0; path=/';
    renderHook(() => useRedirectIfSignedIn(none));
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it('leaves the deleted-account note on /login?account=deleted in view', () => {
    // logout('account-deleted') forgets the session (cookie gone) before the full load.
    mocks.auth = { user: ONBOARDED, loading: false };
    mocks.params = new URLSearchParams('account=deleted');
    document.cookie = 'csrf_token=; Max-Age=0; path=/';
    renderHook(() => useRedirectIfSignedIn(none));
    expect(mocks.replace).not.toHaveBeenCalled();
  });
});
