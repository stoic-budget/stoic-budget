'use client';

import FocusTrap from '@mui/material/Unstable_TrapFocus';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { Bell, X } from '@/app/components/icons';
import { useNotifications } from '@/app/hooks/useNotifications';
import { usePermissions } from '@/app/hooks/usePermissions';
import { useIntlayer } from '@/app/i18n';
import { useExperimentalMode } from '@/app/lib/experimental-mode';
import { AccountMenu } from '../navigation/AccountMenu';
import { activeNavPath, buildNavItems } from '../navigation/helpers/navigation-config';
import { openAppPanel } from '../panels/app-panels-store';

/** More than two digits would not fit the badge; the panel lists every one. */
const MAX_SHOWN_UNREAD = 99;

interface MobileMenuDrawerProps {
  open: boolean;
  onClose: () => void;
}

export function MobileMenuDrawer({ open, onClose }: MobileMenuDrawerProps) {
  const pathname = usePathname();
  const { hasPermission } = usePermissions();
  const { nav, shell } = useIntlayer('navigation');
  const notificationsText = useIntlayer('notificationDropdown');
  const { unreadCount } = useNotifications();
  const unreadShown = unreadCount > MAX_SHOWN_UNREAD ? `${MAX_SHOWN_UNREAD}+` : String(unreadCount);
  // The label replaces the button's content, so the count has to be in it.
  const unreadLabel = notificationsText.unreadCount.value.replace('{{count}}', String(unreadCount));
  const bellLabel =
    unreadCount > 0
      ? `${notificationsText.title.value}, ${unreadLabel}`
      : notificationsText.title.value;

  const navItems = buildNavItems(nav as Parameters<typeof buildNavItems>[0]);
  const experimentalMode = useExperimentalMode();
  const visibleNavItems = navItems.filter(
    item => hasPermission(item.permission) && (!item.experimental || experimentalMode),
  );
  const activePath = activeNavPath(pathname ?? '', visibleNavItems);

  // Close on route change
  useEffect(() => {
    onClose();
  }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  // Lock body scroll when open
  useEffect(() => {
    if (open) {
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = '';
      };
    }
  }, [open]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  return (
    <>
      {/* Backdrop */}
      <div
        className={`seneca-mobile-drawer__backdrop${open ? ' seneca-mobile-drawer__backdrop--visible' : ''}`}
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Drawer panel: inert while slid off-canvas; when open, focus moves in, stays inside
          and returns to the trigger on close. */}
      <FocusTrap open={open}>
        <aside
          className={`seneca-mobile-drawer${open ? ' seneca-mobile-drawer--open' : ''}`}
          aria-label={shell.menu.value}
          inert={!open}
          tabIndex={-1}
        >
          <div className="seneca-mobile-drawer__header">
            <span className="seneca-mobile-drawer__title">{shell.menu}</span>
            <div className="seneca-mobile-drawer__header-actions">
              {/* The phone's way to the notifications the sidebar's bell opens on a desktop.
                  The menu closes first, so the panel is the only layer holding focus. */}
              <button
                type="button"
                className="seneca-mobile-drawer__bell"
                onClick={() => {
                  onClose();
                  openAppPanel('notifications');
                }}
                aria-label={bellLabel}
              >
                <Bell size={20} />
                {unreadCount > 0 ? (
                  <span className="seneca-mobile-drawer__bell-count" aria-hidden="true">
                    {unreadShown}
                  </span>
                ) : null}
              </button>
              <button
                type="button"
                className="seneca-mobile-drawer__close"
                onClick={onClose}
                aria-label={shell.closeMenu.value}
              >
                <X size={20} />
              </button>
            </div>
          </div>

          <nav className="seneca-mobile-drawer__nav">
            {visibleNavItems.map(item => {
              const active = item.path === activePath;
              return (
                <Link
                  key={item.path}
                  href={item.path}
                  className={`seneca-mobile-drawer__item${active ? ' seneca-mobile-drawer__item--active' : ''}`}
                  onClick={onClose}
                >
                  <span className="seneca-mobile-drawer__item-icon">{item.icon}</span>
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="seneca-mobile-drawer__footer">
            <AccountMenu variant="mobile" onAction={onClose} />
          </div>
        </aside>
      </FocusTrap>
    </>
  );
}
