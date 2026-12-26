import { In, type Repository } from 'typeorm';
import { generateTransactionFingerprint } from '../../../common/utils/fingerprint.util';
import { Transaction } from '../../../entities/transaction.entity';
import { sendBackBeforeDirectDelete } from '../../transactions/helpers/rows-deleted-directly';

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

/**
 * Deletes the rows of a statement about to be converted again; receipts approved
 * onto them go back to Review. A copy of an old row stays a copy: call the answer
 * with the new rows to point it at the new version, or the payment counts twice.
 */
export async function removeConvertedRows(
  repository: Repository<Transaction>,
  workspaceId: string,
  statementId: string,
): Promise<(saved: Transaction[]) => Promise<void>> {
  const copies = await repository.manager.transaction(async manager => {
    const where = { workspaceId, statementId };
    const gone = await manager.find(Transaction, { select: { id: true }, where });
    await sendBackBeforeDirectDelete(
      manager,
      workspaceId,
      gone.map(row => row.id),
    );
    const found: Array<{ id: string; fingerprint: string }> = await manager.query(
      `SELECT c.id, o.fingerprint
         FROM transactions c
         JOIN transactions o ON o.id = c.duplicate_of_id AND o.workspace_id = c.workspace_id
        WHERE c.workspace_id = $1 AND o.statement_id = $2 AND c.statement_id IS DISTINCT FROM $2`,
      [workspaceId, statementId],
    );
    await manager.delete(Transaction, where);
    return found;
  });
  return async saved => {
    for (const { id, fingerprint } of copies) {
      const next = saved.find(row => !row.isDuplicate && row.fingerprint === fingerprint);
      if (next) await repository.update({ workspaceId, id }, { duplicateOfId: next.id });
    }
  };
}
