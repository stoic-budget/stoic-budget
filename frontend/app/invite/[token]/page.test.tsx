// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
const session = vi.hoisted(() => ({ signedIn: false }));
vi.mock('@/app/lib/api', () => ({ default: api }));
vi.mock('@/app/lib/csrf', () => ({ hasSessionCookie: () => session.signedIn }));
vi.mock('@/app/lib/query-fn-schema', () => ({
  checkContract: (_name: string, data: unknown) => data,
  reportContractDrift: (_name: string, data: unknown) => data,
}));
vi.mock('next/navigation', () => ({
  useParams: () => ({ token: 'invite-token' }),
  useRouter: () => ({ push: vi.fn() }),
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
});
