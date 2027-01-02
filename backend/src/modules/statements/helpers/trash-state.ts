import type { EntityManager, QueryDeepPartialEntity } from 'typeorm';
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

/**
 * Stores these columns of a statement and nothing else, for the same reason:
 * a full save of what an edit read would write back a trash made meanwhile.
 */
export async function writeStatementColumns(
  manager: EntityManager,
  statement: Statement,
  columns: Partial<Statement>,
): Promise<Statement> {
  // `update()` bumps `updated_at` in the database; the answer shows it too.
  statement.updatedAt = new Date();
  await manager
    .getRepository(Statement)
    .update(
      { id: statement.id, workspaceId: statement.workspaceId },
      columns as QueryDeepPartialEntity<Statement>,
    );
  return statement;
}
