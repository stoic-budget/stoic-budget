// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  closeAppPanel,
  openAppPanelAt,
  openPendingAppPanel,
  useAppPanelState,
} from './app-panels-store';

describe('openAppPanelAt', () => {
  afterEach(() => act(() => closeAppPanel()));

  // #1819 review: opened before the redirect landed, the panel's Back entry was rewritten by it.
  it('waits until the redirect has landed on its page, then opens the panel once', () => {
    const { result } = renderHook(() => useAppPanelState());
    window.history.replaceState(null, '', '/integrations');
    openAppPanelAt('/dashboard', 'plugins', 'webhooks');

    act(() => openPendingAppPanel('/integrations'));
    expect(result.current).toEqual({ panel: null, item: null });

    window.history.replaceState(null, '', '/dashboard');
    act(() => openPendingAppPanel('/dashboard'));
    expect(result.current).toEqual({ panel: 'plugins', item: 'webhooks' });

    act(() => closeAppPanel());
    act(() => openPendingAppPanel('/dashboard'));
    expect(result.current).toEqual({ panel: null, item: null });
  });
});
