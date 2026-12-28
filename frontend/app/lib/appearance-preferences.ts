'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { USER_FORMAT_EVENT } from '@/app/lib/user-format-store';
import type { UiDensity } from '@/app/theme';

export type AppearancePreferences = {
  density: UiDensity;
  reduceMotion: boolean;
};

const DEFAULTS: AppearancePreferences = { density: 'comfortable', reduceMotion: false };

// The OS-level "reduce motion" setting. jsdom and some old browsers have no matchMedia.
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
const systemMotionQuery = (): MediaQueryList | null =>
  typeof window.matchMedia === 'function' ? window.matchMedia(REDUCED_MOTION_QUERY) : null;

const subscribeSystemMotion = (onChange: () => void) => {
  const query = systemMotionQuery();
  query?.addEventListener('change', onChange);
  return () => query?.removeEventListener('change', onChange);
};

/** Whether the OS asks for less motion. False on the server and while hydrating. */
export function useSystemReducesMotion(): boolean {
  return useSyncExternalStore(
    subscribeSystemMotion,
    () => Boolean(systemMotionQuery()?.matches),
    () => false,
  );
}

const readStored = (): AppearancePreferences => {
  if (typeof window === 'undefined') return DEFAULTS;

  try {
    const raw = window.localStorage.getItem('user');
    if (!raw) return DEFAULTS;
    const user = JSON.parse(raw) as Partial<{ uiDensity: UiDensity; reduceMotion: boolean }>;
    return {
      density: user.uiDensity === 'compact' ? 'compact' : 'comfortable',
      reduceMotion: Boolean(user.reduceMotion),
    };
  } catch {
    return DEFAULTS;
  }
};

/**
 * Reads density and reduced motion off the persisted user. Motion is reduced when
 * either the app's own setting or the OS asks for it: the OS setting wins over an
 * app switch left off, as people expect from every other app.
 *
 * Starts from the defaults so the server render and the first client render
 * agree; the stored values arrive in an effect, which also re-themes the app the
 * moment the setting is saved.
 */
export function useAppearancePreferences(): AppearancePreferences {
  const [preferences, setPreferences] = useState<AppearancePreferences>(DEFAULTS);

  useEffect(() => {
    // Bail out when nothing changed: this hook sits at the root of <Providers>,
    // so a fresh object here would re-render the whole tree on every event.
    const sync = () =>
      setPreferences(prev => {
        const stored = readStored();
        const next = {
          ...stored,
          reduceMotion: stored.reduceMotion || Boolean(systemMotionQuery()?.matches),
        };
        return prev.density === next.density && prev.reduceMotion === next.reduceMotion
          ? prev
          : next;
      });
    sync();

    const motionQuery = systemMotionQuery();
    window.addEventListener(USER_FORMAT_EVENT, sync);
    window.addEventListener('storage', sync);
    motionQuery?.addEventListener('change', sync);
    return () => {
      window.removeEventListener(USER_FORMAT_EVENT, sync);
      window.removeEventListener('storage', sync);
      motionQuery?.removeEventListener('change', sync);
    };
  }, []);

  // Motion is a document-level concern: the app renders no <CssBaseline />, so a
  // theme override would never reach the DOM. globals.css keys off this attribute.
  useEffect(() => {
    document.documentElement.dataset.reduceMotion = String(preferences.reduceMotion);
  }, [preferences.reduceMotion]);

  return preferences;
}
