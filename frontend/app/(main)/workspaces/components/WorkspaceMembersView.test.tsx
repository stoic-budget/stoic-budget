import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getQueryClient } from '@/app/lib/query-client';
import { queryKeys } from '@/app/lib/query-keys';

const apiGet = vi.hoisted(() => vi.fn());
const apiPost = vi.hoisted(() => vi.fn());
const apiPatch = vi.hoisted(() => vi.fn());
const apiDelete = vi.hoisted(() => vi.fn());

vi.mock('@/app/lib/api', () => ({
  default: {
    get: apiGet,
    post: apiPost,
    patch: apiPatch,
    delete: apiDelete,
  },
}));

vi.mock('@/app/hooks/useAuth', () => ({
  useAuth: () => ({
    user: { id: 'owner-1' },
  }),
}));

vi.mock('@/app/contexts/WorkspaceContext', () => ({
  useWorkspace: () => ({ currentWorkspace: null }),
}));

vi.mock('react-hot-toast', () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

import WorkspaceMembersView from './WorkspaceMembersView';

const flushPromises = () => new Promise(resolve => setTimeout(resolve, 0));

// Roots are unmounted after each test, so MUI transition timers cannot fire once jsdom is gone.
const roots: Root[] = [];
const mountRoot = (container: HTMLElement) => {
  const root = createRoot(container);
  roots.push(root);
  return root;
};

describe('WorkspaceMembersView', () => {
  afterEach(async () => {
    await act(async () => {
      for (const root of roots.splice(0)) {
        root.unmount();
      }
    });
  });

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    apiGet.mockReset();
    apiPost.mockReset();
    apiPatch.mockReset();
    apiDelete.mockReset();

    // The wire shape of GET /workspaces/me (packages/contracts WorkspaceOverview).
    apiGet.mockResolvedValue({
      data: {
        workspace: {
          id: 'ws-1',
          name: 'Workspace',
          ownerId: 'owner-1',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
        members: [
          {
            id: 'owner-1',
            memberId: 'member-owner-1',
            email: 'owner@example.com',
            name: 'Workspace Owner',
            role: 'owner',
            permissions: null,
            joinedAt: '2026-01-01T00:00:00.000Z',
          },
          {
            id: 'viewer-1',
            memberId: 'member-viewer-1',
            email: 'viewer@example.com',
            name: 'Viewer User',
            role: 'viewer',
            permissions: null,
            joinedAt: '2026-01-05T00:00:00.000Z',
          },
          {
            id: 'member-1',
            memberId: 'member-member-1',
            email: 'member@example.com',
            name: 'Plain Member',
            role: 'member',
            permissions: { canEditStatements: true, canEditCategories: false },
            joinedAt: '2026-01-06T00:00:00.000Z',
          },
        ],
        invitations: [],
      },
    });
  });

  it('renders member controls and pending invitation note', async () => {
    const container = document.createElement('div');
    const root = mountRoot(container);

    await act(async () => {
      root.render(<WorkspaceMembersView />);
    });

    await act(async () => {
      await flushPromises();
    });

    expect(container.textContent).toContain('Sort: Name');
    expect(container.textContent).toContain('Role: All roles');
    expect(container.textContent).not.toContain('Invitations expire in 7 days.');
    expect(container.textContent).toContain('No active invitations.');
  });

  it('hides search, sort and role filter while the owner is alone', async () => {
    apiGet.mockResolvedValue({
      data: {
        workspace: {
          id: 'ws-1',
          name: 'Workspace',
          ownerId: 'owner-1',
          createdAt: '2026-01-01T00:00:00.000Z',
        },
        members: [
          {
            id: 'owner-1',
            memberId: 'member-owner-1',
            email: 'owner@example.com',
            name: 'Owner',
            role: 'owner',
            permissions: null,
            joinedAt: '2026-01-01T00:00:00.000Z',
          },
        ],
        invitations: [],
      },
    });
    const container = document.createElement('div');
    const root = mountRoot(container);

    await act(async () => {
      root.render(<WorkspaceMembersView />);
    });

    await act(async () => {
      await flushPromises();
    });

    expect(container.textContent).toContain('owner@example.com');
    expect(container.textContent).not.toContain('Sort: Name');
    expect(container.textContent).not.toContain('Role: All roles');
    expect(container.querySelector('input[placeholder="Search by email"]')).toBeNull();
  });

  it('says what the chosen role can do in the invite form', async () => {
    const container = document.createElement('div');
    const root = mountRoot(container);

    await act(async () => {
      root.render(<WorkspaceMembersView />);
    });

    await act(async () => {
      await flushPromises();
    });

    const inviteButton = Array.from(container.querySelectorAll('button')).find(
      button => button.textContent === 'Invite member',
    );
    await act(async () => {
      inviteButton?.click();
    });

    const form = container.querySelector('form');
    expect(form?.textContent).toContain(
      'Can work with workspace data based on assigned permissions.',
    );
  });

  it('counts only the toggles a member actually carries', async () => {
    const container = document.createElement('div');
    const root = mountRoot(container);

    await act(async () => {
      root.render(<WorkspaceMembersView />);
    });
    await act(async () => {
      await flushPromises();
    });

    // One of the five is true; the other four are absent or false, and a
    // missing toggle is a right the member does not have.
    expect(container.textContent).toContain('Access permissions · 1/5');
    // Viewers and owners have no toggles to show.
    expect(container.textContent).not.toContain('Access permissions · 0/5');
  });

  it('sends the whole toggle set when one is flipped', async () => {
    apiPatch.mockResolvedValue({ data: {} });
    const container = document.createElement('div');
    const root = mountRoot(container);

    await act(async () => {
      root.render(<WorkspaceMembersView />);
    });
    await act(async () => {
      await flushPromises();
    });

    const trigger = Array.from(container.querySelectorAll('button')).find(button =>
      button.textContent?.includes('Access permissions · 1/5'),
    );
    expect(trigger).toBeTruthy();

    await act(async () => {
      trigger?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flushPromises();
    });

    const categoriesItem = Array.from(document.querySelectorAll('li')).find(item =>
      item.textContent?.includes('Categories'),
    );
    expect(categoriesItem).toBeTruthy();

    await act(async () => {
      categoriesItem?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await flushPromises();
    });

    expect(apiPatch).toHaveBeenCalledWith('/workspaces/ws-1/members/member-1/permissions', {
      permissions: {
        canEditStatements: true,
        canEditCustomTables: false,
        canEditCategories: true,
        canEditDataEntry: false,
        canShareFiles: false,
      },
    });
  });

  it('marks the member lists elsewhere stale after a member is removed', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    apiDelete.mockResolvedValue({ data: {} });
    const key = queryKeys.workspaceMembers('ws-1');
    getQueryClient().setQueryData(key, []);
    const container = document.createElement('div');
    const root = mountRoot(container);
    await act(async () => {
      root.render(<WorkspaceMembersView />);
    });
    await act(async () => {
      await flushPromises();
    });

    const trigger = container.querySelector<HTMLButtonElement>('.members-row-actions');
    await act(async () => {
      trigger?.click();
      await flushPromises();
    });
    const remove = Array.from(document.querySelectorAll('li')).find(
      item => item.textContent === 'Remove from workspace',
    );
    await act(async () => {
      remove?.click();
      await flushPromises();
    });

    expect(apiDelete).toHaveBeenCalled();
    expect(getQueryClient().getQueryState(key)?.isInvalidated).toBe(true);
  });

  it('shows why a handover was refused, not a generic failure (#1877)', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const toast = (await import('react-hot-toast')).default;
    const refused = 'Ownership has already been handed over. Reload the page to see who owns it now.';
    apiPatch.mockRejectedValue(
      Object.assign(new Error('Request failed with status code 409'), {
        isAxiosError: true,
        response: {
          status: 409,
          data: { error: { code: 'WORKSPACE_OWNERSHIP_ALREADY_TRANSFERRED', message: refused } },
        },
      }),
    );
    const container = document.createElement('div');
    const root = mountRoot(container);
    await act(async () => {
      root.render(<WorkspaceMembersView />);
    });
    await act(async () => {
      await flushPromises();
    });

    const roleButtons = Array.from(container.querySelectorAll('button')).filter(
      button => button.textContent === 'Member',
    );
    await act(async () => {
      roleButtons.at(-1)?.click();
      await flushPromises();
    });
    const ownerItem = Array.from(document.querySelectorAll('li')).find(
      item => item.textContent === 'Owner',
    );
    expect(ownerItem).toBeTruthy();
    await act(async () => {
      ownerItem?.click();
      await flushPromises();
      await flushPromises();
    });

    expect(apiPatch).toHaveBeenCalledWith('/workspaces/ws-1/members/member-1/role', { role: 'owner' });
    expect(toast.error).toHaveBeenCalledWith(refused);
  });
});
