import { type EntityManager, In } from 'typeorm';
import { roundToScale } from '../../../common/utils/money.util';
import { Transaction } from '../../../entities/transaction.entity';
import { promoteOne } from '../../transactions/helpers/promote-copies';
import { putBackRepaymentsOf } from '../../transactions/helpers/repayments-on-delete';
import { LOOK_ALIKE_THRESHOLD, lockRestore } from '../../transactions/helpers/restore-look-alikes';
import {
  lockReceiptsForDelete,
  sendBackBeforeDirectDelete,
} from '../../transactions/helpers/rows-deleted-directly';
import { lockDeleteClosure } from '../../transactions/helpers/transaction-delete-links';
import { CrossStatementDeduplicationService } from '../../transactions/services/cross-statement-deduplication.service';
import type { AuditWriter } from '../../transactions/services/reimbursement-category';

/** A copy of a row that goes, with the fingerprint of the row it copies. */
type CopyOfGone = {
  id: string;
  duplicateOfId: string;
  fingerprint: string | null;
  originalFingerprint: string | null;
};

/**
 * Deletes the rows of a statement about to be converted again, in the caller's
 * transaction `tx`. Receipts approved onto them go back to Review (#1884), and a
 * repayment linked to one of them goes back to its own category first, as when the
 * expense is deleted: under the expense's category with no expense, it reads as
 * negative spending (#1945). Receipts are locked before rows, as an approve takes
 * them. Call the answer with the new rows: the copies of the old ones (and of
 * their mirror legs) then follow their payment, so it counts once. A copy points
 * at the new row with the old row's fingerprint; failing that it counts again,
 * unless a new row looks like it (a row edited in the table).
 */
export async function removeConvertedRows(
  tx: EntityManager,
  audit: AuditWriter,
  workspaceId: string,
  statementId: string,
  userId: string,
): Promise<(saved: Transaction[]) => Promise<void>> {
  const transactions = tx.getRepository(Transaction);
  const rows = await transactions.find({
    where: { workspaceId, statementId },
    select: { id: true },
  });
  const rowIds = rows.map(row => row.id);
  let copies: CopyOfGone[] = [];
  if (rowIds.length > 0) {
    // Receipts, then the rows and everything linked to them, as a row delete locks them.
    await lockReceiptsForDelete(tx, workspaceId, rowIds);
    await lockDeleteClosure(tx, workspaceId, rowIds);
    const going = await sendBackBeforeDirectDelete(tx, workspaceId, rowIds);
    await putBackRepaymentsOf(tx, audit, workspaceId, rowIds, userId);
    copies = await tx.query(
      `SELECT c.id, c.duplicate_of_id AS "duplicateOfId", c.fingerprint,
              o.fingerprint AS "originalFingerprint"
         FROM transactions c
         JOIN transactions o ON o.id = c.duplicate_of_id AND o.workspace_id = c.workspace_id
         LEFT JOIN statements s ON s.id = c.statement_id
        WHERE c.workspace_id = $1 AND o.id = ANY($2::uuid[]) AND NOT (c.id = ANY($2::uuid[]))
        ORDER BY (s.deleted_at IS NOT NULL), c.tax_locked, c.transaction_date, c.id`,
      [workspaceId, going],
    );
  }
  await transactions.delete({ workspaceId, statementId });
  return saved => keepCopiesOnce(tx, workspaceId, statementId, copies, saved);
}

async function keepCopiesOnce(
  manager: EntityManager,
  workspaceId: string,
  statementId: string,
  copies: CopyOfGone[],
  saved: Transaction[],
): Promise<void> {
  if (copies.length === 0) return;
  await lockRestore(manager, workspaceId);
  const rows = manager.getRepository(Transaction);
  const freed = new Set<string>();
  const groups = new Map<string, CopyOfGone[]>();
  for (const copy of copies) {
    groups.set(copy.duplicateOfId, [...(groups.get(copy.duplicateOfId) ?? []), copy]);
  }
  for (const group of groups.values()) {
    const next = saved.find(
      row => !row.isDuplicate && row.fingerprint === group[0].originalFingerprint,
    );
    if (next) {
      const ids = group.map(copy => copy.id);
      await rows.update({ workspaceId, id: In(ids) }, { duplicateOfId: next.id });
    } else {
      freed.add(await promoteOne(rows, workspaceId, [], group));
    }
  }
  if (freed.size === 0) return;
  const lookAlikes = await new CrossStatementDeduplicationService(rows).findDuplicates(
    workspaceId,
    statementId,
    LOOK_ALIKE_THRESHOLD,
    undefined,
    true,
    row => freed.has(row.id) && !row.taxLocked,
  );
  for (const { master, duplicates } of lookAlikes) {
    const [{ transaction: copy, similarity, matchType }] = duplicates;
    await rows.update(
      { workspaceId, id: copy.id },
      {
        isDuplicate: true,
        duplicateOfId: master.id,
        duplicateConfidence: roundToScale(similarity),
        duplicateMatchType: matchType,
      },
    );
    await rows.update({ workspaceId, duplicateOfId: copy.id }, { duplicateOfId: master.id });
  }
}
