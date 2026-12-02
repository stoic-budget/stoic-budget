import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import type { WebDAVClient } from 'webdav';
import { BackupConfiguration } from '../../entities';
import { isBackupFileName } from './backup-archive.service';
import { BackupDestinationService } from './backup-destination.service';

/** A WebDAV client with the credentials already in it, and the one folder this app wrote to. */
export type RemoteBackupFolder = { client: WebDAVClient; directory: string; workspaceId: string };

/** Each remote call is cut off after this long: the removal runs unattended. */
const CALL_TIMEOUT_MS = 60_000;

/**
 * Removes the archives a deleted workspace left on its WebDAV destination
 * (#1214), when its owner asked for it. The destination and its encrypted
 * credentials are cascaded away with the workspace, so `locate` reads them
 * first and keeps a ready client; `remove` runs after the delete committed and
 * never throws. Neither holds a database connection while a remote call is in
 * flight, so a slow server cannot starve the pool.
 *
 * Only files this app wrote go: direct entries of the workspace's own folder
 * (`<root>/<backup prefix>/<workspace id>`) named like an archive. Anything else
 * in the folder, the folder when it is not empty, and every other folder stay.
 */
@Injectable()
export class RemoteBackupRemovalService {
  private readonly logger = new Logger(RemoteBackupRemovalService.name);

  constructor(
    private readonly destination: BackupDestinationService,
    @InjectRepository(BackupConfiguration)
    private readonly configurations: Repository<BackupConfiguration>,
  ) {}

  /** Before the delete. Null (and a log line) when there is nothing to remove or it cannot be reached. */
  async locate(workspaceId: string): Promise<RemoteBackupFolder | null> {
    try {
      const configuration = await this.configurations.findOne({ where: { workspaceId } });
      if (!configuration) return null;
      const { client, rootPath } = await this.destination.nextcloudClient(workspaceId);
      const directory = this.destination.remoteDirectory(
        rootPath,
        configuration.destinationPath,
        workspaceId,
      );
      return { client, directory, workspaceId };
    } catch (error) {
      this.logger.warn(`Workspace ${workspaceId}: no remote backups to remove: ${String(error)}`);
      return null;
    }
  }

  /** After the commit, in the background; the caller does not wait for it. */
  removeInBackground(folder: RemoteBackupFolder): void {
    void this.remove(folder);
  }

  async remove({ client, directory, workspaceId }: RemoteBackupFolder): Promise<number> {
    const options = () => ({ signal: AbortSignal.timeout(CALL_TIMEOUT_MS) });
    try {
      const entries = await client.getDirectoryContents(directory, options());
      const archives = entries.filter(
        entry => entry.type === 'file' && isBackupFileName(entry.basename),
      );
      for (const archive of archives) {
        // Built from the folder and the name, never from what the server calls the path.
        await client.deleteFile(`${directory}/${archive.basename}`, options());
      }
      const left = await client.getDirectoryContents(directory, options());
      if (!left.length) {
        await client.deleteFile(directory, options());
      }
      this.logger.log(`Workspace ${workspaceId}: removed ${archives.length} remote backup(s)`);
      return archives.length;
    } catch (error) {
      this.logger.warn(`Workspace ${workspaceId}: remote backups not removed: ${String(error)}`);
      return 0;
    }
  }
}
