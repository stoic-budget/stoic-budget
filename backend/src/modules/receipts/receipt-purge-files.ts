import { promises as fs } from 'node:fs';
import type { Logger } from '@nestjs/common';
import { ArrayContains, type EntityManager } from 'typeorm';
import { fileStillNamed, resolveInUploadsDir } from '../../common/utils/uploads.util';
import { Receipt } from '../../entities/receipt.entity';
import { Statement } from '../../entities/statement.entity';

/**
 * Removes the files of a receipt that was just deleted for good (the row is gone
 * and committed), except those another row still names: a scan's photo is also
 * its statement's file (the statement's own purge removes it once it is the last),
 * and a copy of a past version or a restored backup may point at the same path.
 * Trashed rows count as naming it. A path outside the uploads folder is never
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
    const named =
      (await fileStillNamed(
        manager.getRepository(Receipt),
        'attachmentPaths',
        ArrayContains([filePath]),
      )) || (await fileStillNamed(manager.getRepository(Statement), 'filePath', filePath));
    if (named) continue;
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
