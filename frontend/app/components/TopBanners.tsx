'use client';

import type React from 'react';
import { useEffect, useRef } from 'react';

/**
 * The strips across the top of the app (offline, demo, opened version, past
 * month). On desktop they stay at the top of the window, and their height goes
 * into --seneca-banners-height so the sticky sidebar starts below them and still
 * fits the window instead of sinking under its bottom edge.
 */
export function TopBanners({ children }: { children: React.ReactNode }): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === 'undefined') {
      return;
    }
    const rootStyle = document.documentElement.style;
    const observer = new ResizeObserver(() => {
      // Not offsetHeight: strips are 32.5px high, and rounding leaves a seam.
      const { height } = element.getBoundingClientRect();
      rootStyle.setProperty('--seneca-banners-height', `${height}px`);
    });
    observer.observe(element);
    return (): void => {
      observer.disconnect();
      rootStyle.removeProperty('--seneca-banners-height');
    };
  }, []);
  return (
    <div ref={ref} className="seneca-top-banners">
      {children}
    </div>
  );
}
