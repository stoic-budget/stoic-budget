import { render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from './AuthContext';

// A visitor whose session cookie outlived the session: /auth/me fails. On an
// app page they go to login; on a shared link, made for people without an
// account, they stay and see what was shared.

const mocks = vi.hoisted(() => ({ get: vi.fn(), push: vi.fn(), pathname: '/' }));

vi.mock('@/app/lib/api', () => ({ default: { get: mocks.get, post: vi.fn() } }));
vi.mock('@/app/lib/csrf', () => ({ hasSessionCookie: () => true, clearCsrfCookie: vi.fn() }));
vi.mock('@/app/lib/query-client', () => ({ getQueryClient: () => ({ clear: vi.fn() }) }));
vi.mock('@/app/lib/query-fn-schema', () => ({
  reportContractDrift: async (_name: string, payload: unknown) => payload,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mocks.push }),
  usePathname: () => mocks.pathname,
}));

const visit = (pathname: string) => {
  mocks.pathname = pathname;
  window.history.pushState({}, '', pathname);
  render(
    <AuthProvider>
      <span />
    </AuthProvider>,
  );
};

describe('AuthProvider with a session that has expired', () => {
  beforeEach(() => {
    mocks.get.mockRejectedValue(new Error('401'));
    mocks.push.mockReset();
  });
  afterEach(() => {
    window.history.pushState({}, '', '/');
  });

  it('sends the visitor of an app page to login', async () => {
    visit('/statements');
    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith('/login'));
  });

  it.each(['/shared/token-1', '/shared/tables/token-1', '/shared/invoices/token-1'])(
    'leaves the visitor of a shared link where they are: %s',
    async path => {
      visit(path);
      await waitFor(() => expect(mocks.get).toHaveBeenCalledWith('/auth/me'));
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(mocks.push).not.toHaveBeenCalled();
    },
  );
});

describe('AuthProvider with a user who has not finished onboarding', () => {
  beforeEach(() => {
    mocks.get.mockResolvedValue({
      data: { id: 'user-1', email: 'member-1@example.com', name: 'Member One', onboardingCompletedAt: null },
    });
    mocks.push.mockReset();
  });
  afterEach(() => {
    window.history.pushState({}, '', '/');
  });

  it('sends them to onboarding from an app page', async () => {
    visit('/statements');
    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith('/onboarding'));
  });

  it('lets them read a shared link first', async () => {
    visit('/shared/token-1');
    await waitFor(() => expect(mocks.get).toHaveBeenCalledWith('/auth/me'));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(mocks.push).not.toHaveBeenCalled();
  });
});
