import type { EntityManager } from 'typeorm';
import { Statement } from '../../../entities/statement.entity';

/**
 * Stores whether a statement is in the trash and nothing else. A request reads
 * the statement before it writes, and a parse can store its result (status,
 * totals, log) in between; a full save would write the stale copy back.
 */
export async function writeTrashState(
  manager: EntityManager,
  statement: Pick<Statement, 'id' | 'workspaceId' | 'deletedAt'>,
): Promise<void> {
  await manager
    .getRepository(Statement)
    .update(
      { id: statement.id, workspaceId: statement.workspaceId },
      { deletedAt: statement.deletedAt },
    );
}
