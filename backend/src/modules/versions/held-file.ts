import { readFileSync } from 'node:fs';
import type { KeepFile } from '../backups/backup-data.service';
import type { VersionBlobStore } from './version-blob-store';

/**
 * Stores each document as it is read and keeps only where it is, so a night's
 * version never holds every document of a workspace in memory at once.
 */
export const keepInStore =
  (store: VersionBlobStore, workspaceId: string): KeepFile =>
  async ({ path, contents }) => {
    const stored = store.blobPath(workspaceId, await store.putBytes(workspaceId, contents));
    return {
      path,
      get contents() {
        return readFileSync(stored);
      },
    };
  };
