'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { openAppPanelAt } from '@/app/components/panels/app-panels-store';

/** Plugins are a panel now; the route opens it over the dashboard. */
export default function PluginsRoute(): null {
  const router = useRouter();

  useEffect(() => {
    openAppPanelAt('/dashboard', 'plugins');
    router.replace('/dashboard');
  }, [router]);

  return null;
}
