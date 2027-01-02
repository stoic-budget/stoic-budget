import type { Repository } from 'typeorm';
import type { Statement } from '../../../entities/statement.entity';
import { setAsideStatementRows } from '../../transactions/helpers/take-back-rows';

/**
 * The statement a parse works on, with its workspace. The trash is the
 * member's, not the parse's: its column reads as unset for the whole parse, so
 * no save writes back the state read here (TypeORM leaves an undefined value
 * out of the update, and a save can fill a plain property in again).
 */
export async function statementForParse(
  repository: Repository<Statement>,
  id: string,
): Promise<Statement | null> {
  const statement = await repository.findOne({ where: { id }, relations: { workspace: true } });
  if (statement) {
    Object.defineProperty(statement, 'deletedAt', {
      configurable: true,
      get: () => undefined,
      set: () => {
        // What a save fills in is dropped: the stored column is the trash's.
      },
    });
  }
  return statement;
}

/**
 * Stores the parse's result and answers whether the statement went to the
 * trash while it was parsed. If it did, the rows the parse stored for it are
 * set aside, as trashing set aside the rows it had then.
 */
export async function savedIntoTrash(
  repository: Repository<Statement>,
  statement: Statement,
): Promise<boolean> {
  await repository.save(statement);
  const stored = await repository.findOne({
    where: { id: statement.id },
    select: { id: true, deletedAt: true },
  });
  if (!(stored?.deletedAt && statement.workspaceId)) {
    return false;
  }
  Object.defineProperty(statement, 'deletedAt', {
    configurable: true,
    enumerable: true,
    writable: true,
    value: stored.deletedAt,
  });
  await setAsideStatementRows(repository.manager, statement.workspaceId, [statement.id]);
  return true;
}
