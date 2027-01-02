import type { Repository } from 'typeorm';
import { type Statement, StatementStatus } from '../../../entities/statement.entity';
import { lockCopies } from '../../transactions/helpers/set-aside-rows';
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
 * Answers whether the statement went to the trash while it was parsed, once
 * the parse's result is stored. If it did, the rows the parse stored for it
 * are set aside, as trashing set aside the rows it had then. The check and the
 * set-aside are one transaction that takes the copies lock first and then the
 * statement's row, in the order trash and restore take them, so neither can
 * change the trash state between the two.
 */
export async function setAsideIfTrashed(
  repository: Repository<Statement>,
  statement: Statement,
): Promise<boolean> {
  const { workspaceId } = statement;
  if (!workspaceId) {
    return false;
  }
  return repository.manager.transaction(async manager => {
    await lockCopies(manager, workspaceId);
    const [row] = (await manager.query(
      'SELECT deleted_at FROM statements WHERE id = $1 AND workspace_id = $2 FOR UPDATE',
      [statement.id, workspaceId],
    )) as Array<{ deleted_at: Date | null }>;
    if (!row?.deleted_at) {
      return false;
    }
    await setAsideStatementRows(manager, workspaceId, [statement.id]);
    // The look-alike pass and transfer pairing could not see these rows: a restore runs
    // them (RestoredImportService). A failed parse never gets that far in any case.
    if (statement.status !== StatementStatus.ERROR) {
      await manager.query(
        `UPDATE statements
            SET parsing_details = COALESCE(parsing_details, '{}'::jsonb) || '{"trashedWhileParsed": true}'
          WHERE id = $1 AND workspace_id = $2`,
        [statement.id, workspaceId],
      );
    }
    Object.defineProperty(statement, 'deletedAt', {
      configurable: true,
      enumerable: true,
      writable: true,
      value: row.deleted_at,
    });
    return true;
  });
}
