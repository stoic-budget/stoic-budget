import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { closeAppPanel, useAppPanelState } from '../panels/app-panels-store';
import { MobileMenuDrawer } from './MobileMenuDrawer';

vi.mock('next/navigation', () => ({
  usePathname: () => '/dashboard',
}));

vi.mock('@/app/hooks/usePermissions', () => ({
  usePermissions: () => ({ hasPermission: () => true }),
}));

// The account entry has its own auth, router and notification wiring; this test
// is about the drawer's focus trap, so a focusable stand-in is enough.
vi.mock('../navigation/AccountMenu', () => ({
  AccountMenu: () => (
    <button type="button" className="seneca-account__trigger">
      Account
    </button>
  ),
}));

// Mirrors react-intlayer's renderIntlayerNode: usable as a JSX child and via `.value`.
const node = (v: string) =>
  // biome-ignore lint/complexity/noUselessFragments: Proxy needs an object target — a bare string can't be proxied
  new Proxy(<>{v}</>, {
    get(target, prop, receiver) {
      if (prop === 'value') return v;
      return Reflect.get(target, prop, receiver);
    },
  });

const unread = vi.hoisted(() => ({ count: 0 }));
vi.mock('@/app/hooks/useNotifications', () => ({
  useNotifications: () => ({ unreadCount: unread.count }),
}));

vi.mock('@/app/i18n', () => ({
  useIntlayer: (key: string) =>
    key === 'notificationDropdown'
      ? { title: node('Notifications'), unreadCount: node('{{count}} unread') }
      : {
          nav: new Proxy({}, { get: (_target, navKey) => String(navKey) }),
          shell: { menu: node('Menu'), closeMenu: node('Close menu'), help: node('Help') },
          userMenu: { workspace: node('Workspace'), settings: node('Settings') },
        },
}));

let openDrawer: () => void = () => {};
let closeDrawer: () => void = () => {};

function Harness() {
  const [open, setOpen] = useState(false);
  openDrawer = () => setOpen(true);
  closeDrawer = () => setOpen(false);
  return (
    <>
      <button type="button">Open menu</button>
      <MobileMenuDrawer open={open} onClose={() => setOpen(false)} />
    </>
  );
}

let openPanel: string | null = null;
function PanelProbe() {
  openPanel = useAppPanelState().panel;
  return null;
}

function getDrawer(): HTMLElement {
  return screen.getByRole('complementary', { name: 'Menu', hidden: true });
}

describe('MobileMenuDrawer', () => {
  afterEach(() => {
    unread.count = 0;
    act(() => closeAppPanel());
  });

  it('keeps the closed drawer out of the Tab order', () => {
    render(<Harness />);

    expect(getDrawer()).toHaveAttribute('inert');
  });

  it('moves focus into the open drawer and back to the trigger on close', () => {
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Open menu' });
    trigger.focus();

    act(() => openDrawer());
    const drawer = getDrawer();
    expect(drawer).not.toHaveAttribute('inert');
    expect(drawer.contains(document.activeElement)).toBe(true);

    act(() => closeDrawer());
    expect(document.activeElement).toBe(trigger);
  });

  it('opens the notifications panel from the bell and closes the menu', () => {
    render(
      <>
        <Harness />
        <PanelProbe />
      </>,
    );
    act(() => openDrawer());

    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));

    expect(getDrawer()).toHaveAttribute('inert');
    expect(openPanel).toBe('notifications');
  });

  it('shows how many are unread on the bell and says it in its name', () => {
    unread.count = 3;
    render(<Harness />);
    act(() => openDrawer());

    const bell = screen.getByRole('button', { name: 'Notifications, 3 unread' });
    expect(bell).toHaveTextContent('3');
  });

  it('caps the badge at 99+ but names the full count', () => {
    unread.count = 120;
    render(<Harness />);
    act(() => openDrawer());

    const bell = screen.getByRole('button', { name: 'Notifications, 120 unread' });
    expect(bell).toHaveTextContent('99+');
  });

  it.each([
    [99, '99'],
    [100, '99+'],
  ])('shows %i unread as "%s" on the badge', (count, shown) => {
    unread.count = count;
    render(<Harness />);
    act(() => openDrawer());

    const bell = screen.getByRole('button', { name: `Notifications, ${count} unread` });
    expect(bell.textContent).toBe(shown);
  });

  it('shows no number while nothing is unread', () => {
    render(<Harness />);
    act(() => openDrawer());

    const bell = screen.getByRole('button', { name: 'Notifications' });
    expect(bell.textContent).toBe('');
  });
});
