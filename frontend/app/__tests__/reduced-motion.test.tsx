import { useAppearancePreferences } from '@/app/lib/appearance-preferences';
import { createAppTheme } from '@/app/theme';
import Drawer from '@mui/material/Drawer';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import { ThemeProvider } from '@mui/material/styles';
import { act, render, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const REDUCE = '(prefers-reduced-motion: reduce)';

/** Stands in for the OS setting; `set` flips it the way the OS would, with a change event. */
const stubSystemMotion = (reduce: boolean) => {
  const listeners = new Set<() => void>();
  const query = {
    matches: reduce,
    media: REDUCE,
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  };
  vi.stubGlobal(
    'matchMedia',
    vi.fn((media: string) => (media === REDUCE ? query : { ...query, matches: false, media })),
  );
  return {
    set: (next: boolean) => {
      query.matches = next;
      for (const listener of listeners) listener();
    },
  };
};

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  delete document.documentElement.dataset.reduceMotion;
});

describe('reduced motion from the OS setting', () => {
  it('reduces motion when the OS asks, with the app switch off', () => {
    stubSystemMotion(true);

    const { result } = renderHook(() => useAppearancePreferences());

    expect(result.current.reduceMotion).toBe(true);
    expect(document.documentElement.dataset.reduceMotion).toBe('true');
  });

  it('follows the OS setting when it changes while the app is open', () => {
    const system = stubSystemMotion(false);
    const { result } = renderHook(() => useAppearancePreferences());
    expect(result.current.reduceMotion).toBe(false);

    act(() => system.set(true));

    expect(result.current.reduceMotion).toBe(true);
    expect(document.documentElement.dataset.reduceMotion).toBe('true');
  });

  it('keeps motion when neither the OS nor the app asks to reduce it', () => {
    stubSystemMotion(false);

    const { result } = renderHook(() => useAppearancePreferences());

    expect(result.current.reduceMotion).toBe(false);
    expect(document.documentElement.dataset.reduceMotion).toBe('false');
  });

  it('still honours the app switch on its own', () => {
    stubSystemMotion(false);
    window.localStorage.setItem('user', JSON.stringify({ reduceMotion: true }));

    const { result } = renderHook(() => useAppearancePreferences());

    expect(result.current.reduceMotion).toBe(true);
  });
});

describe('reduced motion in the MUI theme', () => {
  it('zeroes every transition time, so drawers and dialogs do not slide', () => {
    const { duration } = createAppTheme('light', { reduceMotion: true }).transitions;

    expect(duration.enteringScreen).toBe(0);
    expect(duration.leavingScreen).toBe(0);
    expect(duration.standard).toBe(0);
  });

  it('keeps the spring timings otherwise', () => {
    const { duration } = createAppTheme('light').transitions;

    expect(duration.enteringScreen).toBe(400);
    expect(duration.leavingScreen).toBe(300);
  });

  // jsdom drops the inline `transition` MUI writes, so watch when the transition reports done.
  type Overlay = (open: boolean, onEntered: () => void) => ReactNode;
  const msUntilOpen = (reduceMotion: boolean, overlay: Overlay) => {
    vi.useFakeTimers();
    const onEntered = vi.fn();
    const view = (open: boolean) => (
      <ThemeProvider theme={createAppTheme('light', { reduceMotion })}>
        {overlay(open, onEntered)}
      </ThemeProvider>
    );
    const { rerender } = render(view(false));
    rerender(view(true));
    let elapsed = 0;
    while (!onEntered.mock.calls.length && elapsed < 1000) {
      act(() => vi.advanceTimersByTime(1));
      elapsed += 1;
    }
    return elapsed;
  };

  const drawer: Overlay = (open, onEntered) => (
    <Drawer open={open} anchor="right" slotProps={{ transition: { onEntered } }}>
      Edit goal
    </Drawer>
  );

  // Menus grow with timeout="auto": MUI times them by height, not by the duration table.
  const tallMenu: Overlay = (open, onEntered) => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    return (
      <Menu open={open} anchorEl={document.body} slotProps={{ transition: { onEntered } }}>
        <MenuItem>Edit</MenuItem>
      </Menu>
    );
  };

  it('opens a drawer at once instead of sliding for 0.4 s', () => {
    expect(msUntilOpen(true, drawer)).toBeLessThanOrEqual(1);
    expect(screen.getByText('Edit goal')).toBeTruthy();
  });

  it('still slides the drawer in when motion is not reduced', () => {
    expect(msUntilOpen(false, drawer)).toBe(400);
  });

  it('opens a 300 px menu at once instead of growing for about 0.3 s', () => {
    expect(msUntilOpen(true, tallMenu)).toBeLessThanOrEqual(1);
  });

  it('still grows a 300 px menu when motion is not reduced', () => {
    expect(msUntilOpen(false, tallMenu)).toBeGreaterThan(200);
  });
});
