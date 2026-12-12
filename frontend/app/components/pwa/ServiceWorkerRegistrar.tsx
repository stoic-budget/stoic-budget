'use client';

import { useEffect } from 'react';
import { APP_NAME } from '@/app/lib/brand';

/**
 * Registers the app's service worker (public/sw.js). Not in development: the
 * worker would cache dev bundles and hide hot reloads.
 */
export function ServiceWorkerRegistrar(): null {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return;
    if (!('serviceWorker' in navigator)) return;
    // The worker shows the product name on a push with no title of its own.
    const url = `/sw.js?app=${encodeURIComponent(APP_NAME)}`;
    navigator.serviceWorker.register(url, { scope: '/' }).catch(() => {
      // Without a worker the app still works; it just has no offline shell or push.
    });
  }, []);
  return null;
}
