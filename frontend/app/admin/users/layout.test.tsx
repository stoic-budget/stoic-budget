// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({
  current: { user: null as { role: string; permissions?: string[] } | null, loading: false },
}));

vi.mock('@/app/hooks/useAuth', () => ({ useAuth: () => auth.current }));

import UsersLayout from './layout';

const Page = vi.fn(() => <p>users table</p>);
const open = () =>
  render(
    <UsersLayout>
      <Page />
    </UsersLayout>,
  );

describe('/admin/users gate', () => {
  beforeEach(() => Page.mockClear());

  it('tells an ordinary user the page is not theirs, and mounts nothing that asks the server', () => {
    auth.current = { user: { role: 'user' }, loading: false };
    open();

    expect(screen.getByText('This page is for the server’s administrator only.')).toBeTruthy();
    expect(Page).not.toHaveBeenCalled();
  });

  it('waits for the sign-in before deciding', () => {
    auth.current = { user: null, loading: true };
    const { container } = open();

    expect(container.textContent).toBe('');
    expect(Page).not.toHaveBeenCalled();
  });

  it('opens the page for whoever was given the permission by hand', () => {
    auth.current = { user: { role: 'user', permissions: ['user.view_all'] }, loading: false };
    open();

    expect(Page).toHaveBeenCalled();
  });

  it('opens the page for the administrator', () => {
    auth.current = { user: { role: 'admin' }, loading: false };
    open();

    expect(screen.getByText('users table')).toBeTruthy();
  });
});
