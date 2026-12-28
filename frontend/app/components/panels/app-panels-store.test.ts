// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  closeAppPanel,
  openAppPanelAt,
  openPendingAppPanel,
  useAppPanelState,
} from './app-panels-store';

const CLOSED = { panel: null, item: null };

/** Frames the store asked for, run by hand so a test decides when the address catches up. */
let frames: FrameRequestCallback[] = [];
const runFrame = () => {
  const due = frames;
  frames = [];
  act(() => {
    for (const frame of due) {
      frame(0);
    }
  });
};
const goTo = (path: string) => window.history.replaceState(null, '', path);

describe('openAppPanelAt', () => {
  beforeEach(() => {
    frames = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(frame => {
      frames.push(frame);
      return frames.length;
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    act(() => closeAppPanel());
  });

  // #1819 review: opened before the redirect landed, the panel's Back entry was rewritten by it.
  it('waits for the address to show the page, then opens the panel once', () => {
    const { result } = renderHook(() => useAppPanelState());
    goTo('/integrations');
    openAppPanelAt('/dashboard', 'plugins', 'webhooks');

    act(() => openPendingAppPanel('/integrations'));
    expect(result.current).toEqual(CLOSED);

    // The router reports the dashboard a frame before the address shows it.
    act(() => openPendingAppPanel('/dashboard'));
    expect(result.current).toEqual(CLOSED);
    runFrame();
    expect(result.current).toEqual(CLOSED);

    goTo('/dashboard');
    runFrame();
    expect(result.current).toEqual({ panel: 'plugins', item: 'webhooks' });

    act(() => closeAppPanel());
    act(() => openPendingAppPanel('/dashboard'));
    expect(result.current).toEqual(CLOSED);
  });

  // #1819 review: leaving before the redirect landed kept the panel, which then popped up on a
  // later visit to the dashboard.
  it('drops the panel when the person goes somewhere else first', () => {
    const { result } = renderHook(() => useAppPanelState());
    goTo('/plugins');
    openAppPanelAt('/dashboard', 'plugins');

    goTo('/budgets');
    act(() => openPendingAppPanel('/budgets'));
    goTo('/dashboard');
    act(() => openPendingAppPanel('/dashboard'));
    expect(result.current).toEqual(CLOSED);
  });

  it('drops the panel when the address never catches up', () => {
    const { result } = renderHook(() => useAppPanelState());
    goTo('/plugins');
    openAppPanelAt('/dashboard', 'plugins');

    act(() => openPendingAppPanel('/dashboard', 2));
    while (frames.length > 0) {
      runFrame();
    }
    goTo('/dashboard');
    act(() => openPendingAppPanel('/dashboard'));
    expect(result.current).toEqual(CLOSED);
  });

  it('drops the panel when the redirect takes too long', () => {
    const { result } = renderHook(() => useAppPanelState());
    const start = Date.now();
    goTo('/plugins');
    openAppPanelAt('/dashboard', 'plugins');

    vi.spyOn(Date, 'now').mockReturnValue(start + 60_000);
    goTo('/dashboard');
    act(() => openPendingAppPanel('/dashboard'));
    expect(result.current).toEqual(CLOSED);
  });
});
