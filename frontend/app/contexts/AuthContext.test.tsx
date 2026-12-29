import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, useAuthContext } from './AuthContext';

// A visitor whose session cookie outlived the session: /auth/me fails. On an
// app page they go to login; on a shared link, made for people without an
// account, they stay and see what was shared.

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  push: vi.fn(),
  clearCookie: vi.fn(),
  pathname: '/',
}));

vi.mock('@/app/lib/api', () => ({
  default: { get: mocks.get, post: vi.fn(async () => ({})) },
}));
vi.mock('@/app/lib/csrf', () => ({
  hasSessionCookie: () => true,
  clearCsrfCookie: mocks.clearCookie,
}));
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
    mocks.get.mockRejectedValue({ response: { status: 401 } });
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

const profile = {
  id: 'user-1',
  email: 'member-1@example.com',
  name: 'Member One',
  onboardingCompletedAt: '2026-01-01T00:00:00.000Z',
};

function Session() {
  const { user, loading } = useAuthContext();
  return <span data-testid="session">{loading ? 'loading' : (user?.name ?? 'nobody')}</span>;
}

describe('AuthProvider when the server cannot answer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.get.mockReset();
    mocks.push.mockReset();
    mocks.clearCookie.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
    window.history.pushState({}, '', '/');
  });

  const open = async (pathname: string) => {
    mocks.pathname = pathname;
    window.history.pushState({}, '', pathname);
    await act(async () => {
      render(
        <AuthProvider>
          <Session />
        </AuthProvider>,
      );
    });
  };

  it.each([
    ['a 502', { response: { status: 502 } }],
    ['a dropped network', new Error('Network Error')],
  ])('keeps the session on %s and asks again until it answers', async (_name, failure) => {
    mocks.get.mockRejectedValueOnce(failure).mockRejectedValueOnce(failure);
    mocks.get.mockResolvedValue({ data: profile });

    await open('/statements');
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.clearCookie).not.toHaveBeenCalled();
    expect(screen.getByTestId('session').textContent).toBe('loading');

    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(mocks.get).toHaveBeenCalledTimes(2);
    await act(() => vi.advanceTimersByTimeAsync(2000));

    expect(screen.getByTestId('session').textContent).toBe('Member One');
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it('still signs out on a 403', async () => {
    mocks.get.mockRejectedValue({ response: { status: 403 } });
    await open('/statements');
    expect(mocks.clearCookie).toHaveBeenCalled();
    expect(mocks.push).toHaveBeenCalledWith('/login');
  });

  it('does not ask again when only saving the profile in the browser fails', async () => {
    mocks.get.mockResolvedValue({ data: profile });
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded');
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await open('/statements');
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(mocks.get).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('session').textContent).toBe('Member One');
    setItem.mockRestore();
    warn.mockRestore();
  });

  it('does not hold a shared link behind its loader', async () => {
    mocks.get.mockRejectedValue({ response: { status: 502 } });
    await open('/shared/token-1');
    expect(screen.getByTestId('session').textContent).toBe('nobody');
  });
});

describe('logout', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.pushState({}, '', '/');
  });

  it('forgets the open workspace, so the next person does not ask for it', async () => {
    mocks.get.mockReset();
    mocks.get.mockResolvedValue({ data: profile });
    mocks.pathname = '/statements';
    window.history.pushState({}, '', '/statements');
    localStorage.setItem('currentWorkspaceId', 'ws-of-member-one');
    sessionStorage.setItem('currentWorkspaceId', 'ws-of-member-one');
    let logout: () => Promise<void> = async () => {};
    function Grab() {
      logout = useAuthContext().logout;
      return null;
    }
    await act(async () => {
      render(
        <AuthProvider>
          <Grab />
        </AuthProvider>,
      );
    });

    await act(() => logout());

    expect(localStorage.getItem('currentWorkspaceId')).toBeNull();
    expect(sessionStorage.getItem('currentWorkspaceId')).toBeNull();
  });

  it('after a deleted account asks the server nothing and opens the note on sign-in (#1783)', async () => {
    mocks.get.mockReset();
    mocks.get.mockResolvedValue({ data: profile });
    mocks.push.mockReset();
    mocks.pathname = '/settings/profile';
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const api = (await import('@/app/lib/api')).default as unknown as { post: ReturnType<typeof vi.fn> };
    api.post.mockClear();
    let logout: (reason?: 'account-deleted') => Promise<void> = async () => {};
    function Grab() {
      logout = useAuthContext().logout;
      return null;
    }
    await act(async () => {
      render(
        <AuthProvider>
          <Grab />
        </AuthProvider>,
      );
    });

    mocks.push.mockReset();
    await act(() => logout('account-deleted'));

    expect(api.post).not.toHaveBeenCalled();
    expect(assign).toHaveBeenCalledWith('/login?account=deleted');
    expect(mocks.push).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
