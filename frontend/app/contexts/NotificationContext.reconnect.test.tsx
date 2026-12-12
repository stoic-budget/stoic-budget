// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestQueryClient } from '../test/query-wrapper';

const server = vi.hoisted(() => ({ unread: 0, onReconnect: [] as (() => void)[], emit: vi.fn() }));

vi.mock('@/app/lib/api', () => ({ default: { post: vi.fn() } }));
vi.mock('@/app/lib/query-fn-schema', () => ({
  apiQueryDecoded: ({ contract }: { contract: string }) =>
    Promise.resolve(contract === 'UnreadCount' ? { count: server.unread } : { items: [] }),
}));
vi.mock('@/app/lib/socket', () => ({
  connectNotificationsSocket: () => ({
    on: vi.fn(),
    off: vi.fn(),
    emit: server.emit,
    io: {
      on: (_event: string, handler: () => void) => server.onReconnect.push(handler),
      off: vi.fn(),
    },
  }),
  disconnectNotificationsSocket: vi.fn(),
  getNotificationsSocket: () => null,
}));
vi.mock('./WorkspaceContext', () => ({
  useWorkspace: () => ({ currentWorkspace: { id: 'ws-1' }, loading: false }),
}));
vi.mock('./AuthContext', () => ({ useAuthContext: () => ({ user: { id: 'user-1' } }) }));

import { NotificationProvider, useNotifications } from './NotificationContext';

describe('NotificationProvider after the socket was down', () => {
  beforeEach(() => {
    server.unread = 0;
    server.onReconnect = [];
    server.emit.mockClear();
  });

  it('reads the list again and joins the workspace room again', async () => {
    const client = createTestQueryClient();
    const { result } = renderHook(() => useNotifications(), {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={client}>
          <NotificationProvider>{children}</NotificationProvider>
        </QueryClientProvider>
      ),
    });
    await waitFor(() => expect(result.current.isPending).toBe(false));
    server.emit.mockClear();

    // Made while the socket was down: no push ever comes for them.
    server.unread = 3;
    act(() => {
      for (const handler of server.onReconnect) handler();
    });

    await waitFor(() => expect(result.current.unreadCount).toBe(3));
    expect(server.emit).toHaveBeenCalledWith('join-workspace', { workspaceId: 'ws-1' });
  });
});
