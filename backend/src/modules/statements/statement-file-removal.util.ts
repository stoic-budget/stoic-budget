import type { Logger } from '@nestjs/common';
import * as fs from 'fs';
import { ArrayContains, Not, type Repository } from 'typeorm';
import { fileStillNamed } from '../../common/utils/uploads.util';
import { Receipt } from '../../entities/receipt.entity';
import type { Statement } from '../../entities/statement.entity';

/**
 * Deletes a statement's file from disk unless another statement still reads
 * it: every account of a file that prints several is a statement of its own
 * on the same file. A receipt keeps it too: a scan is a statement and a
 * receipt on one photo (#639). A failure is logged; the statement goes either way.
 */
export async function removeStatementFile(
  statements: Repository<Statement>,
  statement: Pick<Statement, 'id' | 'workspaceId' | 'filePath'>,
  logger: Logger,
): Promise<void> {
  // Any workspace, as a safety net: version copies and restored backups get
  // their own statement files today, but a statement elsewhere pointing at
  // this path must not lose it (#789). Only a count, nothing is read.
  const sharedWith = await statements.count({
    where: { filePath: statement.filePath, id: Not(statement.id) },
  });
  if (sharedWith > 0 || !fs.existsSync(statement.filePath)) {
    return;
  }
  const receipts = statements.manager.getRepository(Receipt);
  if (await fileStillNamed(receipts, 'attachmentPaths', ArrayContains([statement.filePath]))) {
    return;
  }
  try {
    fs.unlinkSync(statement.filePath);
  } catch (error) {
    logger.error(`Failed to delete file ${statement.filePath}:`, error);
  }
}
