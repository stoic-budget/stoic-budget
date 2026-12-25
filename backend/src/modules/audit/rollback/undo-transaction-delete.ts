import {
  ConflictException,
  HttpException,
  type Logger,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import type { AuditEvent } from '../../../entities/audit-event.entity';
import { Transaction } from '../../../entities/transaction.entity';
import { daysOfDeletedRows, inFiledPeriod } from '../../tax/deleted-row-days';
import { lockFilings } from '../../tax/filed-periods';
import {
  recordedLinks,
  restoreDeletedTransaction,
} from '../../transactions/helpers/transaction-undo-delete';
import type { AuditWriter } from '../../transactions/services/reimbursement-category';
import type { RollbackResult } from '../interfaces/audit-event.interface';

/** What a restored row points at, by the code that names it when it is gone. */
const REFERENCES = [
  { key: 'categoryId', table: 'categories', code: 'AUDIT_ROLLBACK_CATEGORY_GONE' },
  { key: 'walletId', table: 'wallets', code: 'AUDIT_ROLLBACK_ACCOUNT_GONE' },
  { key: 'branchId', table: 'branches', code: 'AUDIT_ROLLBACK_BRANCH_GONE' },
] as const;

/**
 * Puts a deleted transaction back from its delete entry, once (#1774):
 * - the entry is locked for the length of the undo and spent at its end, so a
 *   second undo, at once or later, finds the row back and is refused (409)
 *   instead of writing the old snapshot over edits made since;
 * - a row dated in a filed tax period stays deleted, as a receipt's restore keeps it;
 * - a row whose category, account or branch is gone stays deleted, saying which;
 * - anything else that fails is "Couldn't roll back this change", never the
 *   database's own words.
 * With a `manager` that is a caller's open transaction it all happens in that transaction.
 */
export async function undoTransactionDelete(
  { auditWriter, logger }: { auditWriter?: AuditWriter; logger: Logger },
  event: AuditEvent,
  manager: EntityManager,
  actor: string,
): Promise<RollbackResult> {
  const diff = Array.isArray(event.diff) ? null : event.diff;
  const side = diff?.before;
  const before =
    side && typeof side === 'object' && !Array.isArray(side)
      ? (side as Record<string, unknown>)
      : null;
  const workspaceId = event.workspaceId ?? (before?.workspaceId as string | undefined);
  if (!(before && workspaceId)) {
    return { success: false, message: 'Missing before state for rollback' };
  }
  try {
    await manager.transaction(async tx => {
      const [held] = (await tx.query(
        'SELECT is_undoable FROM audit_events WHERE id = $1 AND workspace_id = $2 FOR UPDATE',
        [event.id, workspaceId],
      )) as Array<{ is_undoable: boolean }>;
      const back = await tx.exists(Transaction, { where: { id: event.entityId, workspaceId } });
      if (!held?.is_undoable || back) {
        throw new ConflictException(appError('TRANSACTION_ALREADY_BACK'));
      }
      await refuseFiledPeriod(tx, workspaceId, event);
      await refuseGoneReferences(tx, workspaceId, before);
      const links = recordedLinks(event.meta);
      await restoreDeletedTransaction(tx, workspaceId, before, links, auditWriter, actor);
      await tx.query(
        'UPDATE audit_events SET is_undoable = false WHERE id = $1 AND workspace_id = $2',
        [event.id, workspaceId],
      );
    });
    return { success: true, message: 'Delete rolled back' };
  } catch (error) {
    throw rollbackFailed(logger, error);
  }
}

/**
 * A refusal passes as it is; anything else is logged and answered "Couldn't
 * roll back this change": the database's own words never reach the user.
 */
export function rollbackFailed(logger: Logger, error: unknown): HttpException {
  if (error instanceof HttpException) return error;
  logger.error(`Rollback failed: ${error instanceof Error ? error.message : String(error)}`);
  return new UnprocessableEntityException(appError('AUDIT_ROLLBACK_FAILED'));
}

/** Refuses a row (or a mirror leg) dated inside a filed return; holds the filing lock until commit. */
async function refuseFiledPeriod(
  manager: EntityManager,
  workspaceId: string,
  event: AuditEvent,
): Promise<void> {
  const days = daysOfDeletedRows(event);
  const filed = () => new ConflictException(appError('AUDIT_ROLLBACK_PERIOD_FILED'));
  // No date to check against the filed periods: not put back (fail closed).
  if (!days) throw filed();
  await lockFilings(manager, workspaceId);
  for (const day of days) {
    if (await inFiledPeriod(manager, workspaceId, day)) throw filed();
  }
}

/** Refuses a row whose category, account or branch was deleted since the row was. */
async function refuseGoneReferences(
  manager: EntityManager,
  workspaceId: string,
  before: Record<string, unknown>,
): Promise<void> {
  for (const { key, table, code } of REFERENCES) {
    const id = before[key];
    if (typeof id !== 'string') continue;
    const found = (await manager.query(
      `SELECT 1 FROM ${table} WHERE id = $1 AND workspace_id = $2`,
      [id, workspaceId],
    )) as unknown[];
    if (found.length === 0) throw new ConflictException(appError(code));
  }
}
