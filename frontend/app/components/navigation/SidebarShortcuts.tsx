'use client';

import Tooltip from '@mui/material/Tooltip';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type React from 'react';
import { Puzzle, Settings } from '@/app/components/icons';
import { openAppPanel } from '@/app/components/panels/app-panels-store';
import { useWhatsNew } from '@/app/components/whats-new/useWhatsNew';
import { usePermissions } from '@/app/hooks/usePermissions';
import { useIntlayer } from '@/app/i18n';
import {
  buildSettingsHref,
  SETTINGS_PATH,
} from '@/app/settings/profile/helpers/settings-url-state';

/** On the rail the label is folded away, so hover names the row. */
function Named({
  collapsed,
  title,
  children,
}: {
  collapsed: boolean;
  title: string;
  children: React.ReactElement;
}) {
  return collapsed ? (
    <Tooltip title={title} placement="right">
      {children}
    </Tooltip>
  ) : (
    children
  );
}

/**
 * Plugins and Settings, in the sidebar's own rows just above the account entry:
 * places people go to, so they are one click away and not inside the account menu.
 */
export function SidebarShortcuts({ collapsed }: { collapsed: boolean }) {
  const pathname = usePathname() ?? '';
  const { hasPermission } = usePermissions();
  const { userMenu, nav } = useIntlayer('navigation');
  const whatsNewText = useIntlayer('whatsNew');
  const whatsNew = useWhatsNew();
  // The same permission the plugins entry has always carried.
  const canOpenApps = hasPermission('telegram.connect');
  const settingsActive = pathname.startsWith('/settings');

  return (
    <>
      {canOpenApps ? (
        <Named collapsed={collapsed} title={nav.plugins.value}>
          <button
            type="button"
            className="seneca-sidebar__nav-item"
            onClick={() => {
              openAppPanel('plugins');
            }}
          >
            <span className="seneca-sidebar__nav-icon">
              <Puzzle size={18} />
            </span>
            <span className="seneca-sidebar__nav-label">{nav.plugins}</span>
          </button>
        </Named>
      ) : null}

      <Named collapsed={collapsed} title={userMenu.settings.value}>
        <Link
          // With a release not seen yet, Settings leads to the changelog, where it lives.
          href={whatsNew.unseen ? buildSettingsHref('advanced', 'changelog') : SETTINGS_PATH}
          className={`seneca-sidebar__nav-item${settingsActive ? ' seneca-sidebar__nav-item--active' : ''}`}
        >
          <span className="seneca-sidebar__nav-icon-slot">
            <span className="seneca-sidebar__nav-icon">
              <Settings size={18} />
            </span>
            {whatsNew.unseen ? (
              <span
                className="seneca-sidebar__nav-dot"
                role="img"
                aria-label={whatsNewText.newBadge.value}
              />
            ) : null}
          </span>
          <span className="seneca-sidebar__nav-label">{userMenu.settings}</span>
        </Link>
      </Named>
    </>
  );
}
