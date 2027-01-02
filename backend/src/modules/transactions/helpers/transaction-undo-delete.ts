import { ConflictException } from '@nestjs/common';
import { type DeepPartial, type EntityManager, In } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { appError } from '../../../common/errors/app-error';
import { Transaction, TransferPairSource } from '../../../entities/transaction.entity';
import { lockStatements, recountStatementTotals } from '../../statements/helpers/statement-totals';
import type { AuditWriter } from '../services/reimbursement-category';
import { reattachReceipts } from './receipts-on-deleted-rows';
import { putBackRestoredAlone, refileRepaymentsOf } from './repayments-on-delete';
import { type DeletedRowLinks, restoreLinks } from './transaction-delete-links';

/** The links a delete event recorded; an event written before they were recorded has none. */
export function recordedLinks(meta: Record<string, unknown> | null | undefined): DeletedRowLinks {
  const links = meta?.links as Partial<DeletedRowLinks> | undefined;
  return {
    partners: links?.partners ?? [],
    copies: links?.copies ?? [],
    splitSiblings: links?.splitSiblings ?? [],
    reimbursements: links?.reimbursements ?? [],
    mirrors: links?.mirrors ?? [],
    feeBooked: links?.feeBooked === true,
    receipts: links?.receipts ?? [],
  };
}

/**
 * Brings a deleted transaction back from its audit snapshot, in one database
 * transaction with what the delete changed around it (see `restoreLinks`), and
 * recounts its statement.
 *
 * Locks are taken in the order a delete takes them: the rows this undo will
 * change, in id order, then the statement, and only then the insert (whose
 * foreign key to the statement would otherwise hold it first).
 *
 * A link to a row that is gone meanwhile is dropped from the restored row: the
 * foreign key would refuse it, and a duplicate flag without its master would
 * hide the charge for good. A mirror leg comes back only with the row it
 * mirrors: on its own it would be income or spending nobody had. A receipt the
 * delete sent back to Review is approved onto the row again (`reattachReceipts`).
 */
export async function restoreDeletedTransaction(
  manager: EntityManager,
  workspaceId: string,
  before: Record<string, unknown>,
  links: DeletedRowLinks,
  audit?: AuditWriter,
  actorId: string | null = null,
): Promise<void> {
  await manager.transaction(async tx => {
    const repo = tx.getRepository(Transaction);
    const row = repo.create(before as DeepPartial<Transaction>);
    row.workspaceId = workspaceId;

    const linked = [
      row.duplicateOfId,
      row.reimbursementOfId,
      ...links.partners.map(link => link.id),
      ...links.copies.map(link => link.id),
      ...links.splitSiblings.map(link => link.id),
      ...links.reimbursements,
    ].filter((id): id is string => Boolean(id));
    const present = new Set(
      linked.length === 0
        ? []
        : (
            (await tx.query(
              `SELECT id FROM transactions WHERE workspace_id = $1 AND id = ANY($2::uuid[])
               ORDER BY id FOR UPDATE`,
              [workspaceId, [...new Set(linked)]],
            )) as Array<{ id: string }>
          ).map(found => found.id),
    );
    await lockStatements(tx, workspaceId, [row.statementId]);
    // Read again under the lock: a move to the trash may have committed since the first look.
    await refuseTrashedStatement(tx, workspaceId, row.statementId);

    assertMirrorHasPartner(row, links, present);

    if (row.duplicateOfId && !present.has(row.duplicateOfId)) {
      row.isDuplicate = false;
      row.duplicateOfId = null;
      row.duplicateConfidence = null;
      row.duplicateMatchType = null;
    }
    // A repayment back without its expense (deleted with it, still gone) loses the link.
    const expenseGone =
      row.reimbursementOfId && !present.has(row.reimbursementOfId) ? row.reimbursementOfId : null;
    if (expenseGone) {
      row.reimbursementOfId = null;
    }

    // A split part comes back with the bank row's fingerprint it handed on
    // (to a sibling the delete recorded; the last one left lost its split marks).
    const siblings = links.splitSiblings.map(link => link.id);
    if (row.fingerprint && siblings.length > 0) {
      await repo.update(
        { workspaceId, id: In(siblings), fingerprint: row.fingerprint },
        { fingerprint: null },
      );
    }
    // The copy the delete made the original holds the fingerprint the row
    // comes back with: it steps aside until it is the row's copy again.
    const stepped = row.fingerprint
      ? ((
          await tx.query(
            `UPDATE transactions SET fingerprint = NULL WHERE workspace_id = $1
               AND id = ANY($2::uuid[]) AND fingerprint = $3 AND is_duplicate = false RETURNING id`,
            [workspaceId, links.copies.map(copy => copy.id), row.fingerprint],
          )
        )[0] as Array<{ id: string }>)
      : [];
    // Inserted, never saved: `save` finds a row by its id alone, so an id that
    // exists (in any workspace) fails here instead of being written over.
    await repo.insert(row as QueryDeepPartialEntity<Transaction>);
    const saved = row;
    await restoreMirrors(tx, workspaceId, links);
    await restoreLinks(tx, workspaceId, saved, links);
    await reattachReceipts(tx, workspaceId, links.receipts ?? []);
    // The delete put its repayments back under their own category; linked again, they follow it.
    if (audit && links.reimbursements.length > 0) {
      await refileRepaymentsOf(tx, audit, saved, actorId);
    }
    if (audit && expenseGone) {
      await putBackRestoredAlone(tx, audit, saved, expenseGone, actorId);
    }
    if (stepped.length > 0) {
      // Back only on a copy flagged again; one split meanwhile stays without it.
      await tx.query(
        `UPDATE transactions SET fingerprint = $3 WHERE workspace_id = $1
           AND id = ANY($2::uuid[]) AND is_duplicate = true`,
        [workspaceId, stepped.map(copy => copy.id), row.fingerprint],
      );
    }
    await recountStatementTotals(tx, workspaceId, [saved.statementId]);
  });
}

/** A row put back into a statement in the trash would answer "rolled back" and stay out of sight. */
async function refuseTrashedStatement(
  manager: EntityManager,
  workspaceId: string,
  statementId: string | null,
): Promise<void> {
  if (!statementId) return;
  const trashed = (await manager.query(
    'SELECT 1 FROM statements WHERE id = $1 AND workspace_id = $2 AND deleted_at IS NOT NULL',
    [statementId, workspaceId],
  )) as unknown[];
  if (trashed.length > 0) {
    throw new ConflictException(appError('AUDIT_ROLLBACK_STATEMENT_IN_TRASH'));
  }
}

/** A mirror leg comes back only next to the row it mirrors. */
function assertMirrorHasPartner(
  row: Transaction,
  links: DeletedRowLinks,
  present: ReadonlySet<string>,
): void {
  const partnerBack = links.partners.some(partner => present.has(partner.id));
  if (row.transferPairSource === TransferPairSource.MIRROR && !partnerBack) {
    throw new ConflictException(appError('TRANSACTION_CHANGE_NOT_UNDOABLE'));
  }
}

/** The mirror legs deleted with the row, back in its pair. */
async function restoreMirrors(
  manager: EntityManager,
  workspaceId: string,
  links: DeletedRowLinks,
): Promise<void> {
  const repo = manager.getRepository(Transaction);
  for (const mirror of links.mirrors) {
    const leg = repo.create({ ...mirror, workspaceId } as DeepPartial<Transaction>);
    await repo.insert(leg as QueryDeepPartialEntity<Transaction>);
  }
}
