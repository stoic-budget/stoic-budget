import { requestAppOrigin } from '@/modules/workspaces/request-app-origin.util';
import { WorkspacesController } from '@/modules/workspaces/workspaces.controller';

describe('WorkspacesController', () => {
  it('uses Origin header when present', async () => {
    const workspacesService = {
      getWorkspaceOverview: vi.fn(async () => ({ ok: true })),
      inviteMember: vi.fn(),
      removeMember: vi.fn(),
      getInvitationInfo: vi.fn(),
      acceptInvitation: vi.fn(),
    };
    const controller = new WorkspacesController(workspacesService as any);

    const res = await controller.getMyWorkspace(
      { id: 'u1' } as any,
      { headers: { origin: 'https://app.example.com' } } as any,
    );

    expect(res).toEqual({ ok: true });
    expect(workspacesService.getWorkspaceOverview).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'u1' }),
      'https://app.example.com',
      undefined,
    );
  });

  it('answers about the workspace the request has open (#1778)', async () => {
    const workspacesService = { getWorkspaceOverview: vi.fn(async () => ({ ok: true })) };
    const controller = new WorkspacesController(workspacesService as any);

    await controller.getMyWorkspace(
      { id: 'u1' } as any,
      { headers: { 'x-workspace-id': 'ws-open' } } as any,
    );

    expect(workspacesService.getWorkspaceOverview).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'u1' }),
      undefined,
      'ws-open',
    );
  });

  it('falls back to x-forwarded-host when origin/referer missing', async () => {
    const workspacesService = {
      getWorkspaceOverview: vi.fn(async () => ({ ok: true })),
      inviteMember: vi.fn(),
      removeMember: vi.fn(),
      getInvitationInfo: vi.fn(),
      acceptInvitation: vi.fn(async () => ({ ok: true })),
    };
    const controller = new WorkspacesController(workspacesService as any);

    await controller.acceptInvitation({ id: 'u1' } as any, 't1');

    const origin = requestAppOrigin({
      headers: { 'x-forwarded-host': 'api.example.com', 'x-forwarded-proto': 'http' },
    } as any);
    expect(origin).toBe('http://api.example.com');
  });

  describe('deleteWorkspace', () => {
    const folder = { client: {}, directory: '/stoic-backups/ws-1', workspaceId: 'ws-1' };
    const setup = (deleteWorkspace = vi.fn(async () => undefined)) => {
      const order: string[] = [];
      const workspacesService = { deleteWorkspace: vi.fn(async (...args) => { order.push('delete'); return (deleteWorkspace as any)(...args); }) };
      const remote = {
        locate: vi.fn(async () => { order.push('locate'); return folder; }),
        removeInBackground: vi.fn(() => { order.push('remove'); }),
      };
      const controller = new WorkspacesController(workspacesService as any, {} as any, remote as any);
      return { controller, remote, order, workspacesService };
    };

    it('reads the remote folder before the delete and removes it after, without waiting', async () => {
      const { controller, remote, order } = setup();

      await controller.deleteWorkspace({ id: 'u1' } as any, { id: 'ws-1' }, { deleteRemoteBackups: true });

      expect(order).toEqual(['locate', 'delete', 'remove']);
      expect(remote.removeInBackground).toHaveBeenCalledWith(folder);
    });

    it('leaves the remote folder alone unless asked', async () => {
      const { controller, remote } = setup();

      await controller.deleteWorkspace({ id: 'u1' } as any, { id: 'ws-1' }, {});

      expect(remote.locate).not.toHaveBeenCalled();
      expect(remote.removeInBackground).not.toHaveBeenCalled();
    });

    it('removes nothing remote when the delete itself is refused', async () => {
      const { controller, remote } = setup(vi.fn(async () => { throw new Error('only the owner'); }));

      await expect(
        controller.deleteWorkspace({ id: 'u2' } as any, { id: 'ws-1' }, { deleteRemoteBackups: true }),
      ).rejects.toThrow('only the owner');

      expect(remote.removeInBackground).not.toHaveBeenCalled();
    });
  });
});
