'use client';

import { usePathname } from 'next/navigation';
import type React from 'react';
import { useEffect } from 'react';
import { HelpPanel } from '@/app/components/help/HelpPanel';
import { NotificationsPanel } from '@/app/components/notifications/NotificationsPanel';
import { PluginsPanel } from '@/app/plugins/panel/PluginsPanel';
import { openPendingAppPanel } from './app-panels-store';

/**
 * Every panel the account menu and the sidebar can open, mounted once for the
 * whole app so any entry point can slide one over the page the user is on.
 */
export function AppPanels(): React.JSX.Element {
  const pathname = usePathname();
  // After the router has written the address, so a panel's Back entry goes on top of it.
  useEffect(() => openPendingAppPanel(pathname), [pathname]);
  return (
    <>
      <PluginsPanel />
      <NotificationsPanel />
      <HelpPanel />
    </>
  );
}
