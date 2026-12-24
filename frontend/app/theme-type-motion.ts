import type { ThemeOptions } from '@mui/material/styles';

/**
 * Type for every MUI text: leading and tracking shrink as type grows (tight display,
 * open body), and text that must stay readable small opens up a touch instead.
 */
export const appTypography: ThemeOptions['typography'] = {
  fontFamily:
    'var(--font-geist), "Geist", ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif',
  h1: { fontWeight: 500, fontSize: '2.5rem', lineHeight: 1.1, letterSpacing: '-0.025em' },
  h2: { fontWeight: 500, fontSize: '2rem', lineHeight: 1.12, letterSpacing: '-0.02em' },
  h3: { fontWeight: 500, fontSize: '1.75rem', lineHeight: 1.18, letterSpacing: '-0.016em' },
  h4: { fontWeight: 500, fontSize: '1.5rem', lineHeight: 1.22, letterSpacing: '-0.012em' },
  h5: { fontWeight: 500, fontSize: '1.25rem', lineHeight: 1.3, letterSpacing: '-0.008em' },
  h6: { fontWeight: 500, fontSize: '1rem', lineHeight: 1.4, letterSpacing: '-0.004em' },
  body1: { lineHeight: 1.5 },
  body2: { lineHeight: 1.5 },
  caption: { lineHeight: 1.4, letterSpacing: '0.01em' },
  button: { textTransform: 'none', fontWeight: 500 },
};

/**
 * Every MUI transition (menus growing from their trigger, drawers, collapses, dialogs)
 * runs on the critically damped spring defined in styles/themes/_fluid.scss. A spring
 * has no real duration; these are the times it takes to settle, so they are longer
 * than MUI's ease-out defaults while feeling just as quick at the start.
 */
const SPRING = 'var(--ease-spring)';

const springTransitions: ThemeOptions['transitions'] = {
  easing: { easeInOut: SPRING, easeOut: SPRING, easeIn: SPRING, sharp: SPRING },
  duration: {
    shortest: 200,
    shorter: 250,
    short: 300,
    standard: 400,
    complex: 540,
    enteringScreen: 400,
    leavingScreen: 300,
  },
};

/**
 * Reduced motion (the system setting or the app's own): nothing slides or grows, a
 * drawer or menu is simply there. Zero rather than a short fade, so the theme agrees
 * with styles/base/_reduced-motion.scss, which stops every CSS transition anyway.
 */
const stillTransitions: ThemeOptions['transitions'] = {
  easing: springTransitions.easing,
  // Menus, selects, popovers and tooltips grow with timeout="auto", timed by height.
  getAutoHeightDuration: () => 0,
  duration: {
    shortest: 0,
    shorter: 0,
    short: 0,
    standard: 0,
    complex: 0,
    enteringScreen: 0,
    leavingScreen: 0,
  },
};

export const appTransitions = (reduceMotion = false): ThemeOptions['transitions'] =>
  reduceMotion ? stillTransitions : springTransitions;
