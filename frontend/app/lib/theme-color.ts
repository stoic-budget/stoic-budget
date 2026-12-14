import type { ResolvedAppTheme } from './theme-preference';

/** Browser and installed-app chrome (status bar, address bar): the page background of each theme. */
export const THEME_COLOR: Record<ResolvedAppTheme, string> = {
  light: '#f3f2ef',
  dark: '#1b1a18',
};
