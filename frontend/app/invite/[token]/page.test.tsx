// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
const session = vi.hoisted(() => ({ signedIn: false }));
vi.mock('@/app/lib/api', () => ({ default: api }));
vi.mock('@/app/lib/csrf', () => ({ hasSessionCookie: () => session.signedIn }));
vi.mock('@/app/lib/query-fn-schema', () => ({
  checkContract: (_name: string, data: unknown) => data,
  reportContractDrift: (_name: string, data: unknown) => data,
}));
const nav = vi.hoisted(() => ({ steps: [] as string[] }));
vi.mock('next/navigation', () => ({
  useParams: () => ({ token: 'invite-token' }),
  useRouter: () => ({ push: (path: string) => nav.steps.push(`push ${path}`) }),
}));
vi.mock('@/app/hooks/useAuth', () => ({
  useAuth: () => ({ forgetSession: () => nav.steps.push('forget session') }),
}));
vi.mock('@/app/i18n', () => {
  // Rendered keys read as their own name ("subtitle", "accept"); others as { value: name }.
  const values = (name: string): unknown =>
    new Proxy({ value: name }, { get: (target, key: string) => (key in target ? target.value : values(key)) });
  const strings = new Proxy({}, { get: (_target, key: string) => key });
  const t = new Proxy({}, {
    get: (_target, key: string) =>
      key === 'title' || key === 'subtitle' ? key : key === 'actions' ? strings : values(key),
  });
  return { useIntlayer: () => t };
});

import AcceptInvitePage from './page';

const invitation = {
  status: 'pending',
  email: 'member-1@example.com',
  workspace: { id: 'ws-1', name: 'ACME Household' },
  role: 'member',
  expiresAt: null,
};

describe('invite page', () => {
  beforeEach(() => {
    api.get.mockReset();
    api.get.mockImplementation(async (url: string) =>
      url === '/auth/me'
        ? { data: { id: 'u-1', email: 'member-1@example.com', name: 'Member One' } }
        : { data: invitation },
    );
  });

  it('asks someone signed out to log in or sign up', async () => {
    session.signedIn = false;
    render(<AcceptInvitePage />);
    expect(await screen.findByText('register')).toBeTruthy();
    expect(screen.getByText('subtitle')).toBeTruthy();
  });

  it('does not ask the invited person, already signed in, to log in', async () => {
    session.signedIn = true;
    render(<AcceptInvitePage />);
    // Not even on the first render, before the session has loaded.
    expect(screen.queryByText('subtitle')).toBeNull();
    expect(await screen.findByText('accept')).toBeTruthy();
    expect(screen.queryByText('subtitle')).toBeNull();
  });

  // #1786: /login sends a signed-in person on, so the app-wide user must be
  // gone before the push, or "log in with another account" never shows the form.
  it('forgets the session before sending a wrong account to log in again', async () => {
    session.signedIn = true;
    nav.steps = [];
    api.post.mockResolvedValue({ data: {} });
    api.get.mockImplementation(async (url: string) =>
      url === '/auth/me'
        ? { data: { id: 'u-2', email: 'member-2@example.com', name: 'Member Two' } }
        : { data: invitation },
    );
    render(<AcceptInvitePage />);

    fireEvent.click(await screen.findByText('loginAnother'));

    await waitFor(() => expect(nav.steps).toHaveLength(2));
    expect(api.post).toHaveBeenCalledWith('/auth/logout');
    expect(nav.steps[0]).toBe('forget session');
    expect(nav.steps[1]).toMatch(/^push \/login/);
  });
});
