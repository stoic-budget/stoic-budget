import type { QueryDeepPartialEntity, Repository } from 'typeorm';
import { withHiddenTags } from '../../../common/utils/tag-privacy.util';
import type { Statement, Tag } from '../../../entities';
import { dateOnly } from '../statement-date-only.util';

/*
 * An edit reads the statement, changes a field or two and writes. A full save
 * would also write back every other column as it was read, `deleted_at` among
 * them, and undo a trash made in between, so edits write their own columns.
 * `update()` bumps `updated_at` in the database; the answer shows it too.
 */

/** `parsingDetails` as `update()` takes it. */
const details = (statement: Pick<Statement, 'parsingDetails'>) =>
  statement.parsingDetails as QueryDeepPartialEntity<Statement>['parsingDetails'];

/** The balances and period an edit set, with their copy in the parse's notes. */
export async function writeMetadata(
  repository: Repository<Statement>,
  statement: Statement,
): Promise<Statement> {
  if (statement.parsingDetails) {
    statement.parsingDetails = {
      ...statement.parsingDetails,
      metadataExtracted: {
        ...(statement.parsingDetails.metadataExtracted || {}),
        balanceStart: statement.balanceStart ?? undefined,
        balanceEnd: statement.balanceEnd ?? undefined,
        dateFrom: dateOnly(statement.statementDateFrom),
        dateTo: dateOnly(statement.statementDateTo),
      },
    };
  }
  statement.updatedAt = new Date();
  const { id, workspaceId, balanceStart, balanceEnd, statementDateFrom, statementDateTo } =
    statement;
  await repository.update(
    { id, workspaceId },
    {
      balanceStart,
      balanceEnd,
      statementDateFrom,
      statementDateTo,
      parsingDetails: details(statement),
    },
  );
  return statement;
}

/** A confirmed balance: the new status and the note of who confirmed it. */
export async function writeBalanceConfirmation(
  repository: Repository<Statement>,
  statement: Statement,
): Promise<Statement> {
  statement.updatedAt = new Date();
  await repository.update(
    { id: statement.id, workspaceId: statement.workspaceId },
    { status: statement.status, parsingDetails: details(statement) },
  );
  return statement;
}

/**
 * Stores a statement's tag links and nothing else: TypeORM leaves out the
 * columns an entity doesn't carry, and diffs the links against the stored ones.
 * The statement was loaded by id and its access checked just before.
 * Another member's private tags on the statement stay where they are.
 */
export async function writeStatementTags(
  repository: Repository<Statement>,
  statement: Pick<Statement, 'id' | 'tags'>,
  tags: Tag[],
  viewer: Parameters<typeof withHiddenTags>[2],
): Promise<void> {
  await repository.save({
    id: statement.id,
    tags: withHiddenTags(tags, statement.tags, viewer),
  } as Statement);
}
