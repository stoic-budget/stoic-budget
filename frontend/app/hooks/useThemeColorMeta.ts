'use client';

import { useEffect } from 'react';
import { THEME_COLOR } from '@/app/lib/theme-color';
import type { ResolvedAppTheme } from '@/app/lib/theme-preference';

/**
 * The server sends one theme-color per system scheme, but the app has its own light/dark
 * choice: a phone in light mode showing the dark theme kept a light status bar over it.
 * Once the theme is known, every theme-color tag takes that theme's colour.
 */
export function useThemeColorMeta(theme: ResolvedAppTheme, ready: boolean): void {
  useEffect(() => {
    if (!ready) return;
    for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
      meta.content = THEME_COLOR[theme];
    }
  }, [theme, ready]);
}
