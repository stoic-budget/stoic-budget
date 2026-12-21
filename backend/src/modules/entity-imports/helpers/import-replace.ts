import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { type EntityManager, In, IsNull } from 'typeorm';
import type { PermissionSubject } from '../../../common/authz/request-permissions';
import { appError } from '../../../common/errors/app-error';
import { assertRowsRemovable } from '../../../common/utils/tax-lock.util';
import type { RunEntityImportBody } from '../../../contracts';
import { FileType, Statement, StatementStatus } from '../../../entities/statement.entity';
import { Transaction } from '../../../entities/transaction.entity';
import { WorkspaceMember } from '../../../entities/workspace-member.entity';
import { ensureCanModifyStatement } from '../../statements/statement-access';
import {
  setAsideStatementRows,
  takeBackStatementRows,
} from '../../transactions/helpers/take-back-rows';
import type { ImportContext, RowResult } from '../targets/target.types';

/**
 * The statement the import is asked to replace, or null. An API key may import,
 * not throw a document away, so it cannot name one.
 */
export function replacedStatementId(
  dto: RunEntityImportBody,
  apiKey: PermissionSubject['apiKey'],
): string | null {
  const id = dto.target === 'transactions' ? (dto.options?.replacesStatementId ?? null) : null;
  if (id && apiKey) {
    throw new ForbiddenException(appError('STATEMENT_EDIT_FORBIDDEN'));
  }
  return id;
}

/**
 * Runs the import and, when it replaces a CSV or Excel statement that could not
 * be read, moves that one to the trash in the same transaction: the person ends
 * up with one document. An import that writes no statement is refused, so the
 * old one stays. A dry run only checks that it may be replaced.
 */
export async function runReplacing(
  ctx: ImportContext,
  dryRun: boolean,
  run: () => Promise<RowResult[]>,
): Promise<RowResult[]> {
  const id = ctx.replacesStatementId;
  if (!id) {
    return run();
  }
  const { manager, workspaceId, userId } = ctx;
  const statements = manager.getRepository(Statement);
  const statement = await statements.findOne({
    where: {
      id,
      workspaceId,
      deletedAt: IsNull(),
      fileType: In([FileType.CSV, FileType.XLSX]),
      status: In([StatementStatus.ERROR, StatementStatus.NEEDS_REVIEW]),
    },
    ...(dryRun ? {} : { lock: { mode: 'pessimistic_write' as const } }),
  });
  if (!statement) {
    throw new NotFoundException(appError('STATEMENT_NOT_FOUND'));
  }
  await ensureCanModifyStatement(
    manager.getRepository(WorkspaceMember),
    statement,
    userId,
    workspaceId,
  );
  await assertRowsRemovable(manager.getRepository(Transaction), { statementId: id, workspaceId });
  if (dryRun) {
    return run();
  }
  // Before the rows go in: the old ones give up their place to the same rows read again.
  await setAsideStatementRows(manager, workspaceId, [id]);
  await statements.update({ id, workspaceId }, { deletedAt: new Date() });
  const results = await run();
  if (!ctx.created.some(ref => ref.kind === 'statement')) {
    throw new BadRequestException(appError('IMPORT_NO_VALID_ROWS'));
  }
  ctx.updated.push({ kind: 'statement', id, before: {} });
  return results;
}

/** Undo of a replacing import: the old statement comes out of the trash, if it is still there. */
export async function restoreReplacedStatement(
  manager: EntityManager,
  workspaceId: string,
  id: string,
): Promise<void> {
  const statements = manager.getRepository(Statement);
  const statement = await statements.findOne({ where: { id, workspaceId } });
  if (!statement?.deletedAt) {
    return;
  }
  await statements.update({ id, workspaceId }, { deletedAt: null });
  await takeBackStatementRows(manager, workspaceId, [id], new Map([[id, statement.deletedAt]]));
}
