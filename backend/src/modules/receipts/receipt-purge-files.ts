import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Logger } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { resolveInUploadsDir } from '../../common/utils/uploads.util';

/**
 * Whether a receipt or a statement (in any workspace, trashed ones too) still
 * names this file. Rows may spell one path several ways (`sub/../x.jpg`,
 * `//`, a trailing slash), so the candidates are the rows whose path holds the
 * file's name, and each is compared by the path it resolves to. When the question
 * itself fails the file is kept: an orphaned file beats a lost one.
 */
async function stillNamed(manager: EntityManager, resolved: string): Promise<boolean> {
  const like = `%${path.basename(resolved).replace(/[\\%_]/g, '\\$&')}%`;
  try {
    const receipts = (await manager.query(
      'SELECT p AS path FROM receipts, unnest(attachment_paths) AS p WHERE p LIKE $1',
      [like],
    )) as Array<{ path: string }>;
    const statements = (await manager.query(
      'SELECT file_path AS path FROM statements WHERE file_path LIKE $1',
      [like],
    )) as Array<{ path: string }>;
    return [...receipts, ...statements].some(row => path.resolve(row.path) === resolved);
  } catch {
    return true;
  }
}

/**
 * Removes the files of a receipt that was just deleted for good (the row is gone
 * and committed), except those another row still names: a scan's photo is also
 * its statement's file (the statement's own purge removes it once it is the last),
 * and a copy of a past version or a restored backup may point at the same path.
 * Trashed rows count as naming it, whichever way the path is spelled. A path outside the uploads folder is never
 * touched. A failure is logged: the receipt is gone either way.
 */
export async function removeReceiptFiles(
  manager: EntityManager,
  paths: readonly string[] | null | undefined,
  logger: Logger,
): Promise<number> {
  let removed = 0;
  for (const filePath of new Set(paths ?? [])) {
    const inside = resolveInUploadsDir(filePath);
    if (!inside) continue;
    if (await stillNamed(manager, inside)) continue;
    try {
      await fs.unlink(inside);
      removed += 1;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        logger.error(`Failed to delete file ${filePath}:`, error);
      }
    }
  }
  return removed;
}
