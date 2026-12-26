import { In, type Repository } from 'typeorm';
import { generateTransactionFingerprint } from '../../../common/utils/fingerprint.util';
import { roundToScale } from '../../../common/utils/money.util';
import { Transaction } from '../../../entities/transaction.entity';
import { promoteOne } from '../../transactions/helpers/promote-copies';
import { LOOK_ALIKE_THRESHOLD, lockRestore } from '../../transactions/helpers/restore-look-alikes';
import { sendBackBeforeDirectDelete } from '../../transactions/helpers/rows-deleted-directly';
import { CrossStatementDeduplicationService } from '../../transactions/services/cross-statement-deduplication.service';

/** A table row converted to an expense: no account, so date, amount and merchant identify it. */
export function convertedRowFingerprint(
  workspaceId: string,
  row: { transactionDate: Date; amount: number; currency: string; merchant: string },
): string {
  return generateTransactionFingerprint({
    workspaceId,
    accountNumber: '',
    date: row.transactionDate,
    amount: row.amount,
    currency: row.currency,
    direction: 'debit',
    merchant: row.merchant,
  });
}

/**
 * Flags repeats the way statement parsing does: a draft whose fingerprint is
 * already in the workspace, or earlier in this batch, is still saved, but
 * `isDuplicate` keeps it out of the unique index `(workspace_id, fingerprint)
 * WHERE is_duplicate = false` and out of the totals. Answers a warning per
 * flagged row, `drafts[i]` being the transaction of `rows[i]`.
 */
export async function flagRepeatedRows(
  repository: Repository<Transaction>,
  workspaceId: string,
  drafts: Transaction[],
  rows: ReadonlyArray<{ rowNumber: number }>,
): Promise<string[]> {
  const fingerprints = [...new Set(drafts.map(draft => draft.fingerprint).filter(Boolean))];
  const existing = fingerprints.length
    ? await repository.find({
        where: { workspaceId, fingerprint: In(fingerprints), isDuplicate: false },
        select: { id: true, fingerprint: true },
      })
    : [];
  const owner = new Map(existing.map(row => [row.fingerprint, row.id]));
  const seen = new Set<string>();
  const warnings: string[] = [];

  drafts.forEach((draft, index) => {
    if (!draft.fingerprint) {
      return;
    }
    if (owner.has(draft.fingerprint) || seen.has(draft.fingerprint)) {
      draft.isDuplicate = true;
      draft.duplicateOfId = owner.get(draft.fingerprint) ?? null;
      warnings.push(`row ${rows[index].rowNumber} flagged as duplicate`);
      return;
    }
    seen.add(draft.fingerprint);
  });
  return warnings;
}

/** A copy of a row that goes, with the fingerprint of the row it copies. */
type CopyOfGone = {
  id: string;
  duplicateOfId: string;
  fingerprint: string | null;
  originalFingerprint: string | null;
};

/**
 * Deletes the rows of a statement about to be converted again; receipts approved
 * onto them go back to Review. Call the answer with the new rows: the copies of
 * the old ones (and of their mirror legs) then follow their payment, so it counts
 * once. A copy points at the new row with the old row's fingerprint; failing
 * that it counts again, unless a new row looks like it (a row edited in the table).
 */
export async function removeConvertedRows(
  repository: Repository<Transaction>,
  workspaceId: string,
  statementId: string,
): Promise<(saved: Transaction[]) => Promise<void>> {
  const copies = await repository.manager.transaction(async manager => {
    const where = { workspaceId, statementId };
    const gone = await manager.find(Transaction, { select: { id: true }, where });
    const going = await sendBackBeforeDirectDelete(
      manager,
      workspaceId,
      gone.map(row => row.id),
    );
    const found: CopyOfGone[] = await manager.query(
      `SELECT c.id, c.duplicate_of_id AS "duplicateOfId", c.fingerprint,
              o.fingerprint AS "originalFingerprint"
         FROM transactions c
         JOIN transactions o ON o.id = c.duplicate_of_id AND o.workspace_id = c.workspace_id
         LEFT JOIN statements s ON s.id = c.statement_id
        WHERE c.workspace_id = $1 AND o.id = ANY($2::uuid[]) AND NOT (c.id = ANY($2::uuid[]))
        ORDER BY (s.deleted_at IS NOT NULL), c.tax_locked, c.transaction_date, c.id`,
      [workspaceId, going],
    );
    await manager.delete(Transaction, where);
    return found;
  });
  return saved => keepCopiesOnce(repository, workspaceId, statementId, copies, saved);
}

async function keepCopiesOnce(
  repository: Repository<Transaction>,
  workspaceId: string,
  statementId: string,
  copies: CopyOfGone[],
  saved: Transaction[],
): Promise<void> {
  if (copies.length === 0) return;
  await repository.manager.transaction(async manager => {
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
  });
}
