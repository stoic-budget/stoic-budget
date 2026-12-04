'use client';

import { useSyncExternalStore } from 'react';

export type ViewportBreakpoint = 'mobile' | 'tablet' | 'desktop';

const MOBILE_QUERY = '(max-width: 767px)';
const TABLET_QUERY = '(min-width: 768px) and (max-width: 1023px)';

const getBreakpointFromMedia = (
  mobileMatches: boolean,
  tabletMatches: boolean,
): ViewportBreakpoint => {
  if (mobileMatches) {
    return 'mobile';
  }

  if (tabletMatches) {
    return 'tablet';
  }

  return 'desktop';
};

const hasMatchMedia = (): boolean =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function';

const getCurrentBreakpoint = (): ViewportBreakpoint => {
  if (!hasMatchMedia()) {
    return 'desktop';
  }

  const mobile = window.matchMedia(MOBILE_QUERY);
  const tablet = window.matchMedia(TABLET_QUERY);

  return getBreakpointFromMedia(mobile.matches, tablet.matches);
};

/** The server knows no viewport, so it always renders the desktop markup. */
const getServerBreakpoint = (): ViewportBreakpoint => 'desktop';

const subscribeToMediaQuery = (mediaQuery: MediaQueryList, listener: () => void) => {
  if (typeof mediaQuery.addEventListener === 'function') {
    mediaQuery.addEventListener('change', listener);
    return () => mediaQuery.removeEventListener('change', listener);
  }

  mediaQuery.addListener(listener);
  return () => mediaQuery.removeListener(listener);
};

const subscribeToBreakpoint = (listener: () => void) => {
  if (!hasMatchMedia()) {
    return () => undefined;
  }

  const unsubscribeMobile = subscribeToMediaQuery(window.matchMedia(MOBILE_QUERY), listener);
  const unsubscribeTablet = subscribeToMediaQuery(window.matchMedia(TABLET_QUERY), listener);

  return () => {
    unsubscribeMobile();
    unsubscribeTablet();
  };
};

/**
 * Reads the server's answer while hydrating, so a phone's first client render matches
 * the server's HTML, and the real viewport everywhere else (no desktop frame when
 * a component mounts during client navigation).
 */
export function useBreakpoint(): ViewportBreakpoint {
  return useSyncExternalStore(subscribeToBreakpoint, getCurrentBreakpoint, getServerBreakpoint);
}

export function useIsMobile(): boolean {
  return useBreakpoint() === 'mobile';
}

export function useIsTablet(): boolean {
  return useBreakpoint() === 'tablet';
}
