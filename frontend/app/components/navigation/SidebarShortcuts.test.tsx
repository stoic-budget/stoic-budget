// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SidebarShortcuts } from './SidebarShortcuts';

const permissions = vi.hoisted(() => ({ granted: [] as string[] }));
const whatsNew = vi.hoisted(() => ({ unseen: false }));
const openAppPanel = vi.hoisted(() => vi.fn());
const route = vi.hoisted(() => ({ pathname: '/' }));

vi.mock('next/navigation', () => ({ usePathname: () => route.pathname }));
vi.mock('@/app/components/panels/app-panels-store', () => ({ openAppPanel }));
vi.mock('@/app/hooks/usePermissions', () => ({
  usePermissions: () => ({
    hasPermission: (permission: string) => permissions.granted.includes(permission),
  }),
}));
vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({
    userMenu: { settings: 'Settings' },
    nav: { plugins: 'Plugins' },
    newBadge: { value: 'newBadge' },
  }),
}));
vi.mock('@/app/components/whats-new/useWhatsNew', () => ({
  useWhatsNew: () => ({ latest: null, unseen: whatsNew.unseen }),
}));

afterEach(() => {
  permissions.granted = [];
  whatsNew.unseen = false;
  route.pathname = '/';
  openAppPanel.mockReset();
});

describe('SidebarShortcuts', () => {
  it('links Settings to the profile page and leaves Plugins out without the permission', () => {
    render(<SidebarShortcuts collapsed={false} />);

    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute(
      'href',
      '/settings/profile',
    );
    expect(screen.queryByRole('button', { name: 'Plugins' })).toBeNull();
  });

  it('opens the plugins panel for whoever may connect apps', () => {
    permissions.granted = ['telegram.connect'];
    render(<SidebarShortcuts collapsed={false} />);

    fireEvent.click(screen.getByRole('button', { name: 'Plugins' }));

    expect(openAppPanel).toHaveBeenCalledWith('plugins');
  });

  it('dots Settings for a new release and leads to the changelog', () => {
    whatsNew.unseen = true;
    render(<SidebarShortcuts collapsed={false} />);

    const settings = screen.getByRole('link', { name: /Settings/ });
    expect(settings.querySelector('[role="img"][aria-label="newBadge"]')).not.toBeNull();
    expect(settings).toHaveAttribute('href', '/settings/profile?tab=advanced&section=changelog');
  });

  it('marks Settings as the current page inside /settings', () => {
    route.pathname = '/settings/profile';
    render(<SidebarShortcuts collapsed={false} />);

    expect(screen.getByRole('link', { name: 'Settings' })).toHaveClass(
      'seneca-sidebar__nav-item--active',
    );
  });
});
