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

/** The statement an import takes the place of, and the row count the person agreed to. */
export interface Replacement {
  id: string;
  confirmedRows: number | null;
}

/**
 * What the import is asked to replace, or null. An API key may import, not
 * throw a document away, so it cannot name one.
 */
export function replacementOf(
  dto: RunEntityImportBody,
  apiKey: PermissionSubject['apiKey'],
): Replacement | null {
  const id = dto.target === 'transactions' ? dto.options?.replacesStatementId : null;
  if (!id) {
    return null;
  }
  if (apiKey) {
    throw new ForbiddenException(appError('STATEMENT_EDIT_FORBIDDEN'));
  }
  return { id, confirmedRows: dto.options?.confirmFewerRows ?? null };
}

/**
 * Rows carrying something a new reading of the file would lose: hidden as
 * private, confirmed, or worked on by hand. Asked over every member's rows, so
 * the refusal is one wording that says nothing about whose row or which.
 */
const WORKED_ON = `
  SELECT 1 FROM transactions t
   WHERE t.workspace_id = $1 AND t.statement_id = $2 AND (
     t.is_private OR t.private_category_id IS NOT NULL OR t.is_verified
     OR t.category_source = 'manual' OR t.payee_source = 'manual'
     OR t.transfer_pair_source = 'manual' OR t.budgets_set_by_hand
     OR t.split_group_id IS NOT NULL OR t.reimbursement_of_id IS NOT NULL
     OR EXISTS (SELECT 1 FROM transactions r
                 WHERE r.workspace_id = $1 AND r.reimbursement_of_id = t.id)
     OR EXISTS (SELECT 1 FROM notes n WHERE n.workspace_id = $1 AND n.transaction_id = t.id)
     OR EXISTS (SELECT 1 FROM transaction_attachments a
                 WHERE a.workspace_id = $1 AND a.transaction_id = t.id)
     OR EXISTS (SELECT 1 FROM receipts c WHERE c.workspace_id = $1 AND c.transaction_id = t.id)
     OR EXISTS (SELECT 1 FROM payable_payments p WHERE p.transaction_id = t.id)
     OR EXISTS (SELECT 1 FROM payables b
                 WHERE b.workspace_id = $1 AND b.linked_transaction_id = t.id
                   AND b.deleted_at IS NULL)
     OR EXISTS (SELECT 1 FROM audit_events e
                 WHERE e.workspace_id = $1 AND e.entity_id = t.id
                   AND e.entity_type = 'transaction' AND e.action = 'update'
                   AND e.actor_type = 'user'))
   LIMIT 1`;

/**
 * The statement, if this person may replace it now; the rows it holds. Both the
 * check before the columns are mapped and the import itself (`lock`) ask here.
 */
export async function replaceableStatement(
  manager: EntityManager,
  workspaceId: string,
  userId: string,
  id: string,
  lock = false,
): Promise<{ rows: number }> {
  const statement = await manager.getRepository(Statement).findOne({
    where: {
      id,
      workspaceId,
      deletedAt: IsNull(),
      fileType: In([FileType.CSV, FileType.XLSX]),
      status: In([StatementStatus.ERROR, StatementStatus.NEEDS_REVIEW]),
    },
    ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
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
  const transactions = manager.getRepository(Transaction);
  await assertRowsRemovable(transactions, { statementId: id, workspaceId });
  if (lock) {
    // Held to the end of the import: nobody confirms or edits a row in between.
    await manager.query(
      'SELECT id FROM transactions WHERE workspace_id = $1 AND statement_id = $2 FOR UPDATE',
      [workspaceId, id],
    );
  }
  const workedOn: unknown[] = await manager.query(WORKED_ON, [workspaceId, id]);
  if (workedOn.length > 0) {
    throw new BadRequestException(appError('STATEMENT_REPLACE_REFUSED'));
  }
  return { rows: await transactions.count({ where: { statementId: id, workspaceId } }) };
}

/**
 * Runs the import and, when it replaces a CSV or Excel statement that could not
 * be read, moves that one to the trash in the same transaction: the person ends
 * up with one document. An import that writes no statement is refused, so the
 * old one stays, and so is one with fewer rows than the old one unless the
 * person agreed to that count. A dry run only checks that it may be replaced.
 */
export async function runReplacing(
  ctx: ImportContext,
  dryRun: boolean,
  run: () => Promise<RowResult[]>,
): Promise<RowResult[]> {
  if (!ctx.replaces) {
    return run();
  }
  const { manager, workspaceId, userId } = ctx;
  const { id, confirmedRows } = ctx.replaces;
  const held = await replaceableStatement(manager, workspaceId, userId, id, !dryRun);
  if (dryRun) {
    return run();
  }
  // Before the rows go in: the old ones give up their place to the same rows read again.
  await setAsideStatementRows(manager, workspaceId, [id]);
  // The database's clock, as the new rows' `created_at`: a restore from the
  // trash then compares them as rows stored while this one was away.
  await manager.getRepository(Statement).update({ id, workspaceId }, { deletedAt: () => 'now()' });
  const results = await run();
  if (!ctx.created.some(ref => ref.kind === 'statement')) {
    throw new BadRequestException(appError('IMPORT_NO_VALID_ROWS'));
  }
  const created = results.filter(result => result.status === 'created').length;
  if (created < held.rows && confirmedRows !== created) {
    throw new BadRequestException(
      appError('STATEMENT_REPLACE_FEWER_ROWS', { created, held: held.rows }),
    );
  }
  ctx.updated.push({ kind: 'statement', id, before: {} });
  return results;
}

/**
 * Undo of a replacing import: the old statement comes out of the trash. Deleted
 * for good meanwhile, the undo is refused: it would only remove the new rows.
 */
export async function restoreReplacedStatement(
  manager: EntityManager,
  workspaceId: string,
  id: string,
): Promise<void> {
  const statements = manager.getRepository(Statement);
  const statement = await statements.findOne({ where: { id, workspaceId } });
  if (!statement) {
    throw new NotFoundException(appError('STATEMENT_NOT_FOUND'));
  }
  if (!statement.deletedAt) {
    return;
  }
  await statements.update({ id, workspaceId }, { deletedAt: null });
  await takeBackStatementRows(manager, workspaceId, [id], new Map([[id, statement.deletedAt]]));
}
