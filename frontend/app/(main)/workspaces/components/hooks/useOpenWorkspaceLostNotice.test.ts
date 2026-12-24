import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { markOpenWorkspaceLost } from '@/app/lib/open-workspace';

const toastMock = vi.hoisted(() => vi.fn());
vi.mock('react-hot-toast', () => ({ default: toastMock }));
vi.mock('@/app/i18n', () => ({
  useIntlayer: () => ({ notice: { value: 'You no longer have access to the workspace' } }),
}));

import { useOpenWorkspaceLostNotice } from './useOpenWorkspaceLostNotice';

describe('useOpenWorkspaceLostNotice (#1786)', () => {
  beforeEach(() => {
    toastMock.mockReset();
    sessionStorage.clear();
  });

  it('says why a person landed here, once', () => {
    markOpenWorkspaceLost();

    renderHook(() => useOpenWorkspaceLostNotice());
    renderHook(() => useOpenWorkspaceLostNotice());

    expect(toastMock).toHaveBeenCalledTimes(1);
    expect(toastMock.mock.calls[0][0]).toBe('You no longer have access to the workspace');
  });

  it('says nothing on an ordinary visit', () => {
    renderHook(() => useOpenWorkspaceLostNotice());
    expect(toastMock).not.toHaveBeenCalled();
  });
});
