import { RemoteBackupRemovalService } from '../../../../src/modules/backups/remote-backup-removal.service';

/** A deleted workspace's remote archives go, and only archives (#1214). */
describe('RemoteBackupRemovalService', () => {
  const DIRECTORY = '/stoic-backups/ws-1';
  const file = (basename: string, type = 'file') => ({ type, basename, filename: `${DIRECTORY}/${basename}` });

  const clientOf = (listings: unknown[][]) => ({
    getDirectoryContents: vi.fn(async () => listings.shift() ?? []),
    deleteFile: vi.fn(async () => undefined),
  });
  const serviceOf = (client: unknown, configuration: unknown = { destinationPath: 'stoic-backups', destinationKind: 'nextcloud' }) => {
    const destination = {
      nextcloudClient: vi.fn(async () => ({ client, rootPath: '/' })),
      remoteDirectory: vi.fn((_root: string, destination: string, id: string) => `/${destination}/${id}`),
    };
    const configurations = { findOne: vi.fn(async () => configuration) };
    return { service: new RemoteBackupRemovalService(destination as never, configurations as never), destination };
  };

  it('deletes the archives by their own name and nothing else in the folder', async () => {
    const client = clientOf([
      [
        file('2026-12-01.seneca-backup'),
        file('older.lumio-backup'),
        file('notes.txt'),
        file('holiday.jpg'),
        file('2026-12-02.seneca-backup.partial'),
        file('sub.seneca-backup', 'directory'),
      ],
      [file('notes.txt')],
    ]);
    const { service } = serviceOf(client);

    const removed = await service.remove({ client: client as never, directory: DIRECTORY, workspaceId: 'ws-1' });

    expect(removed).toBe(2);
    expect(client.deleteFile.mock.calls.map(([target]) => target).sort()).toEqual([
      `${DIRECTORY}/2026-12-01.seneca-backup`,
      `${DIRECTORY}/older.lumio-backup`,
    ]);
  });

  it('never trusts the path the server reports: a name with a path in it is not deleted outside the folder', async () => {
    const client = clientOf([[{ type: 'file', basename: 'x.seneca-backup', filename: '/other/x.seneca-backup' }], []]);
    const { service } = serviceOf(client);

    await service.remove({ client: client as never, directory: DIRECTORY, workspaceId: 'ws-1' });

    expect(client.deleteFile).toHaveBeenCalledWith(`${DIRECTORY}/x.seneca-backup`, expect.anything());
  });

  it('removes the workspace folder only when nothing else is left in it', async () => {
    const empty = clientOf([[file('a.seneca-backup')], []]);
    await serviceOf(empty).service.remove({ client: empty as never, directory: DIRECTORY, workspaceId: 'ws-1' });
    expect(empty.deleteFile).toHaveBeenLastCalledWith(DIRECTORY, expect.anything());

    const kept = clientOf([[file('a.seneca-backup')], [file('notes.txt')]]);
    await serviceOf(kept).service.remove({ client: kept as never, directory: DIRECTORY, workspaceId: 'ws-1' });
    expect(kept.deleteFile).not.toHaveBeenCalledWith(DIRECTORY, expect.anything());
  });

  it('does not throw when the server is down, and reports nothing removed', async () => {
    const client = { getDirectoryContents: vi.fn(async () => { throw new Error('ECONNREFUSED'); }), deleteFile: vi.fn() };
    const { service } = serviceOf(client);

    await expect(service.remove({ client: client as never, directory: DIRECTORY, workspaceId: 'ws-1' })).resolves.toBe(0);
    expect(client.deleteFile).not.toHaveBeenCalled();
  });

  it('locates the workspace folder with its client before the delete', async () => {
    const client = clientOf([]);
    const { service, destination } = serviceOf(client);

    await expect(service.locate('ws-1')).resolves.toEqual({ client, directory: '/stoic-backups/ws-1', workspaceId: 'ws-1' });
    expect(destination.nextcloudClient).toHaveBeenCalledWith('ws-1');
  });

  it('locates nothing when backups go to a local destination', async () => {
    const { service, destination } = serviceOf(clientOf([]), { destinationPath: 'x', destinationKind: 'local' });

    expect(await service.locate('ws-1')).toBeNull();
    expect(destination.nextcloudClient).not.toHaveBeenCalled();
  });

  it('stops when the time limit for the whole removal is reached', async () => {
    const client = clientOf([[file('a.seneca-backup'), file('b.seneca-backup')], []]);
    client.deleteFile.mockImplementation(async () => {
      await new Promise(resolve => setTimeout(resolve, 30));
    });
    const { service } = serviceOf(client);

    const removed = await service.remove({ client: client as never, directory: DIRECTORY, workspaceId: 'ws-1' }, 20);

    expect(removed).toBe(0);
    expect(client.deleteFile).toHaveBeenCalledTimes(1);
  });

  it('locates nothing without a backup setting or a connected destination', async () => {
    expect(await serviceOf(clientOf([]), null).service.locate('ws-1')).toBeNull();

    const { service, destination } = serviceOf(clientOf([]));
    destination.nextcloudClient.mockRejectedValue(new Error('BACKUP_NEXTCLOUD_NOT_CONNECTED'));
    expect(await service.locate('ws-1')).toBeNull();
  });
});
