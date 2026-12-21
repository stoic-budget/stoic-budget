import { BadRequestException, ForbiddenException, Logger, NotFoundException } from '@nestjs/common';
import { type EntityManager, In, IsNull } from 'typeorm';
import type { PermissionSubject } from '../../../common/authz/request-permissions';
import { appError } from '../../../common/errors/app-error';
import { assertRowsRemovable } from '../../../common/utils/tax-lock.util';
import type { RunEntityImportBody } from '../../../contracts';
import { FileType, Statement, StatementStatus } from '../../../entities/statement.entity';
import { Transaction } from '../../../entities/transaction.entity';
import { WorkspaceMember } from '../../../entities/workspace-member.entity';
import { flagStatementLookAlikes } from '../../parsing/helpers/cross-statement-repeats.helper';
import { ensureCanModifyStatement } from '../../statements/statement-access';
import { lockRestore } from '../../transactions/helpers/restore-look-alikes';
import {
  setAsideStatementRows,
  takeBackStatementRows,
} from '../../transactions/helpers/take-back-rows';
import { CrossStatementDeduplicationService } from '../../transactions/services/cross-statement-deduplication.service';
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
 * private, confirmed, added, deleted or worked on by hand, or linked to
 * something else. Asked over every member's rows, so the refusal is one wording
 * that says nothing about whose row or which. A row with no fingerprint was
 * typed in: every reading of a file fingerprints its rows.
 */
const LINKED_FROM = [
  'notes',
  'transaction_attachments',
  'receipts',
  'payable_payments',
  'goal_contributions',
  'goal_items',
  'investment_trades',
  'item_images',
  'owed_amounts',
];

const WORKED_ON = `
  SELECT 1 FROM transactions t
   WHERE t.workspace_id = $1 AND t.statement_id = $2 AND (
     t.is_private OR t.private_category_id IS NOT NULL OR t.is_verified
     OR t.fingerprint IS NULL
     -- A row someone merged by hand as a duplicate, or kept as the original of one.
     OR t.duplicate_match_type ~ '(^|:)manual$'
     OR EXISTS (SELECT 1 FROM transactions m
                 WHERE m.workspace_id = $1 AND m.duplicate_of_id = t.id
                   AND m.duplicate_match_type ~ '(^|:)manual$')
     -- A private tag is a link, not a column, and the trail keeps no entry of it.
     -- Rules never apply one, so it is a person's act, except a habit on a payee it
     -- remembers: the new rows of that payee get it again by themselves.
     OR EXISTS (SELECT 1 FROM transaction_tags tt JOIN tags g ON g.id = tt.tag_id
                 WHERE tt.transaction_id = t.id AND g.workspace_id = $1
                   AND g.owner_member_id IS NOT NULL
                   AND NOT (g.kind = 'habit' AND EXISTS (
                         SELECT 1 FROM habit_payees hp
                          WHERE hp.tag_id = g.id AND hp.payee_id = t.payee_id)))
     OR t.category_source = 'manual' OR t.payee_source = 'manual'
     OR t.transfer_pair_source = 'manual' OR t.budgets_set_by_hand
     OR t.split_group_id IS NOT NULL OR t.reimbursement_of_id IS NOT NULL
     OR EXISTS (SELECT 1 FROM transactions r
                 WHERE r.workspace_id = $1 AND t.id IN
                       (r.reimbursement_of_id, r.loan_interest_of_id, r.transfer_fee_of_id))
     ${LINKED_FROM.map(table => `OR EXISTS (SELECT 1 FROM ${table} l WHERE l.transaction_id = t.id)`).join('\n     ')}
     -- The app links subscription payments by itself: only a link someone made counts.
     OR EXISTS (SELECT 1 FROM audit_events s
                 WHERE s.workspace_id = $1 AND s.entity_type = 'subscription'
                   AND s.meta->>'change' IN ('charge_recorded', 'charge_linked')
                   AND s.meta->'charge'->>'transactionId' = t.id::text)
     OR EXISTS (SELECT 1 FROM payables b
                 WHERE b.workspace_id = $1 AND b.linked_transaction_id = t.id
                   AND b.deleted_at IS NULL)
     OR EXISTS (SELECT 1 FROM audit_events e
                 WHERE e.workspace_id = $1 AND e.entity_id = t.id
                   AND e.entity_type = 'transaction' AND e.action = 'update'
                   AND e.actor_type = 'user'))
  UNION ALL
  SELECT 1 FROM audit_events d
   WHERE d.workspace_id = $1 AND d.entity_type = 'transaction' AND d.action = 'delete'
     AND d.actor_type = 'user' AND d.meta->>'statementId' = $2::text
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
  run: (preview: boolean) => Promise<RowResult[]>,
): Promise<RowResult[]> {
  if (!ctx.replaces) {
    return run(dryRun);
  }
  const { manager, workspaceId, userId } = ctx;
  const { id, confirmedRows } = ctx.replaces;
  // The locks of an upload's look-alike pass and of the trash, before any row lock.
  if (!dryRun) {
    await lockRestore(manager, workspaceId);
  }
  const held = await replaceableStatement(manager, workspaceId, userId, id, !dryRun);
  // Counted before anything is written: a refusal then leaves nothing behind,
  // the new statement's file included.
  const preview = await run(true);
  if (dryRun) {
    return preview;
  }
  const created = preview.filter(result => result.status === 'created').length;
  // Nothing to put in its place: an empty statement does not take its rows away.
  if (created === 0 && held.rows > 0) {
    throw new BadRequestException(appError('IMPORT_NO_VALID_ROWS'));
  }
  if (created < held.rows && confirmedRows !== created) {
    throw new BadRequestException(
      appError('STATEMENT_REPLACE_FEWER_ROWS', { created, held: held.rows }),
    );
  }
  // Before the rows go in: the old ones give up their place to the same rows read again.
  await setAsideStatementRows(manager, workspaceId, [id]);
  // Only links the app made by itself are left (a person's link refused the
  // replacement above); the new rows get theirs, so the old ones would pay twice.
  // Kept in the batch: an undo puts them back with the old rows.
  const [{ charges }] = (await manager.query(
    `WITH gone AS (
       DELETE FROM subscription_charges WHERE workspace_id = $1 AND transaction_id IN
         (SELECT id FROM transactions WHERE workspace_id = $1 AND statement_id = $2)
       RETURNING *)
     SELECT COALESCE(jsonb_agg(to_jsonb(gone)), '[]'::jsonb) AS charges FROM gone`,
    [workspaceId, id],
  )) as Array<{ charges: unknown[] }>;
  // The database's clock, as the new rows' `created_at`: a restore from the
  // trash then compares them as rows stored while this one was away.
  await manager.getRepository(Statement).update({ id, workspaceId }, { deletedAt: () => 'now()' });
  const results = await run(false);
  // A row stored between the count and the write turns one of them into a repeat.
  const wroteRows = results.filter(result => result.status === 'created').length;
  if (wroteRows < created) {
    if (wroteRows === 0 && held.rows > 0) {
      throw new BadRequestException(appError('IMPORT_NO_VALID_ROWS'));
    }
    if (wroteRows < held.rows && confirmedRows !== wroteRows) {
      throw new BadRequestException(
        appError('STATEMENT_REPLACE_FEWER_ROWS', { created: wroteRows, held: held.rows }),
      );
    }
  }
  const written = ctx.created.find(ref => ref.kind === 'statement');
  if (!written) {
    throw new BadRequestException(appError('IMPORT_NO_VALID_ROWS'));
  }
  await flagRepeatsOfOtherStatements(manager, workspaceId, written.id);
  ctx.updated.push({ kind: 'statement', id, before: { charges } });
  return results;
}

/**
 * The statement being replaced may have had rows set aside as repeats of
 * another upload's. An import's fingerprints differ from an upload's, so the
 * upload's look-alike pass runs on the new rows, or confirming them would
 * count those payments twice.
 */
async function flagRepeatsOfOtherStatements(
  manager: EntityManager,
  workspaceId: string,
  statementId: string,
): Promise<void> {
  const rows = manager.getRepository(Transaction);
  await flagStatementLookAlikes(
    new CrossStatementDeduplicationService(rows),
    rows,
    Object.assign(new Statement(), { id: statementId, workspaceId }),
    new Logger('ImportReplace'),
  );
}

/**
 * Undo of a replacing import: the old statement comes out of the trash, for
 * whoever could have replaced it. Deleted for good meanwhile, the undo is
 * refused: it would only remove the new rows.
 */
export async function restoreReplacedStatement(
  manager: EntityManager,
  workspaceId: string,
  userId: string,
  id: string,
  before: Record<string, unknown> = {},
): Promise<void> {
  const statements = manager.getRepository(Statement);
  const statement = await statements.findOne({ where: { id, workspaceId } });
  if (!statement) {
    throw new NotFoundException(appError('STATEMENT_NOT_FOUND'));
  }
  await ensureCanModifyStatement(
    manager.getRepository(WorkspaceMember),
    statement,
    userId,
    workspaceId,
  );
  if (statement.deletedAt) {
    await statements.update({ id, workspaceId }, { deletedAt: null });
    await takeBackStatementRows(manager, workspaceId, [id], new Map([[id, statement.deletedAt]]));
  }
  // Also when somebody took it out of the trash first: the rows are live either way.
  await putBackCharges(manager, workspaceId, before);
}

/**
 * The app's own subscription payments on the old rows, taken off at the
 * replacement. Whatever the new rows' links left in their place wins (one
 * payment per row), and a subscription or row gone meanwhile is skipped.
 */
async function putBackCharges(
  manager: EntityManager,
  workspaceId: string,
  before: Record<string, unknown>,
): Promise<void> {
  await manager.query(
    `INSERT INTO subscription_charges
       SELECT c.* FROM jsonb_populate_recordset(NULL::subscription_charges, $2::jsonb) c
        WHERE c.workspace_id = $1
          AND EXISTS (SELECT 1 FROM subscriptions s WHERE s.id = c.subscription_id AND s.workspace_id = $1)
          AND EXISTS (SELECT 1 FROM transactions t WHERE t.id = c.transaction_id AND t.workspace_id = $1)
     ON CONFLICT DO NOTHING`,
    [workspaceId, JSON.stringify(before.charges ?? [])],
  );
}
