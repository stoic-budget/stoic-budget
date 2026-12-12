import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceTimeZone } from './useWorkspaceTimeZone';

const mocks = vi.hoisted(() => ({
  patch: vi.fn(),
  refresh: vi.fn(async () => undefined),
  workspace: { current: null as Record<string, unknown> | null },
}));

vi.mock('@/app/lib/api', () => ({ default: { patch: mocks.patch } }));
vi.mock('@/app/contexts/WorkspaceContext', () => ({
  useWorkspace: () => ({
    currentWorkspace: mocks.workspace.current,
    refreshWorkspaces: mocks.refresh,
  }),
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

const workspace = (memberRole: string, settings: Record<string, unknown> | null = null) => ({
  id: 'workspace-1',
  memberRole,
  settings,
});

describe('useWorkspaceTimeZone', () => {
  afterEach(() => {
    mocks.patch.mockReset();
    mocks.refresh.mockClear();
  });

  it('reads the zone saved on the workspace, empty while there is none', () => {
    mocks.workspace.current = workspace('owner', { timeZone: 'Pacific/Kiritimati' });
    expect(renderHook(() => useWorkspaceTimeZone('x'), { wrapper }).result.current.zone).toBe(
      'Pacific/Kiritimati',
    );

    mocks.workspace.current = workspace('owner', { monthStart: { kind: 'last_day' } });
    expect(renderHook(() => useWorkspaceTimeZone('x'), { wrapper }).result.current.zone).toBe('');
  });

  it('sends the zone picked, and null to follow the owner again', async () => {
    mocks.workspace.current = workspace('admin');
    mocks.patch.mockResolvedValue({ data: {} });
    const { result } = renderHook(() => useWorkspaceTimeZone('x'), { wrapper });

    await act(async () => result.current.save('America/New_York'));
    expect(mocks.patch).toHaveBeenLastCalledWith('/workspaces/workspace-1', {
      timeZone: 'America/New_York',
    });

    await act(async () => result.current.save(''));
    expect(mocks.patch).toHaveBeenLastCalledWith('/workspaces/workspace-1', { timeZone: null });
    expect(mocks.refresh).toHaveBeenCalledTimes(2);
  });

  it('reports a refused save with the fallback text and does not claim it saved', async () => {
    mocks.workspace.current = workspace('owner');
    mocks.patch.mockRejectedValue(new Error('refused'));
    const { result } = renderHook(() => useWorkspaceTimeZone('Could not save'), { wrapper });

    await act(async () => result.current.save('Europe/Berlin'));

    expect(result.current.error).toBe('Could not save');
    expect(result.current.saved).toBe(false);
  });

  it.each([
    ['owner', true],
    ['admin', true],
    ['member', false],
    ['viewer', false],
    ['accountant', false],
  ])('lets a %s edit: %s', (role, allowed) => {
    mocks.workspace.current = workspace(role);
    expect(renderHook(() => useWorkspaceTimeZone('x'), { wrapper }).result.current.canEdit).toBe(
      allowed,
    );
  });
});
