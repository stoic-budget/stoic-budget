/** The service worker is a static file: the product name reaches it in its own address. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { render } from '@testing-library/react';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ServiceWorkerRegistrar } from '@/app/components/pwa/ServiceWorkerRegistrar';
import { APP_NAME } from '@/app/lib/brand';

/** Runs public/sw.js as registered from `address` and delivers one push without a title. */
function pushTitle(address: string, data: unknown): string {
  const handlers: Record<string, (event: unknown) => void> = {};
  const showNotification = vi.fn();
  runInNewContext(readFileSync(join(__dirname, '../../public/sw.js'), 'utf8'), {
    URL,
    self: {
      location: new URL(address),
      registration: { showNotification },
      addEventListener: (name: string, handler: (event: unknown) => void) => {
        handlers[name] = handler;
      },
    },
  });
  handlers.push?.({ data, waitUntil: () => {} });
  return showNotification.mock.calls[0]?.[0];
}

describe('service worker push title', () => {
  it('is the product name the app was built with', () => {
    expect(pushTitle('http://stand.test/sw.js?app=My%20Books', null)).toBe('My Books');
    const plainText = {
      json: () => {
        throw new Error('not JSON');
      },
      text: () => 'Rent is due',
    };
    expect(pushTitle('http://stand.test/sw.js?app=My%20Books', plainText)).toBe('My Books');
  });

  it('is registered with that name', () => {
    const register = vi.fn(async () => undefined);
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubGlobal('navigator', { serviceWorker: { register } });

    render(createElement(ServiceWorkerRegistrar));

    expect(register).toHaveBeenCalledWith(`/sw.js?app=${encodeURIComponent(APP_NAME)}`, {
      scope: '/',
    });
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
});
