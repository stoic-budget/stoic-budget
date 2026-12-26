import type { EntityManager } from 'typeorm';
import { roundToScale } from '../../../common/utils/money.util';
import { Transaction } from '../../../entities/transaction.entity';
import { CrossStatementDeduplicationService } from '../services/cross-statement-deduplication.service';
import { lockCopies } from './set-aside-rows';

/** The same bar an upload's look-alike pass uses (`flagStatementLookAlikes`). */
export const LOOK_ALIKE_THRESHOLD = 0.85;

const lookAlikeLock = (manager: Pick<EntityManager, 'query'>, workspaceId: string) =>
  manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
    `look-alikes:${workspaceId}`,
  ]);

/**
 * The locks a restore (and the repair command) takes first, before any row
 * lock: the look-alike lock an upload's pass holds while it reads and writes
 * rows, then the copies lock. One order everywhere (look-alikes, copies,
 * rows) keeps a restore, an upload, a trash and the repair from deadlocking.
 */
export async function lockRestore(
  manager: Pick<EntityManager, 'query'>,
  workspaceId: string,
): Promise<void> {
  await lookAlikeLock(manager, workspaceId);
  await lockCopies(manager, workspaceId);
}

/**
 * Statements back from the trash: rows stored while they were away, worded
 * differently from rows that count again (a second export of the same days),
 * would count beside them. Their rows are compared with the pass an upload
 * runs, against the rows of other statements stored since the statement went
 * to the trash (`trashedAt`) or in a statement touched since (one restored
 * after it, whose copy was in the trash too). A match is flagged as a copy of
 * the other row: the one waiting for review (not approved), the later one when
 * both wait, and its own copies follow it. Approved rows, rows on a filed
 * return, in a transfer, or standing in for a row in the trash are left alone,
 * so nothing is made to count nowhere.
 *
 * Runs under the lock an upload's look-alike pass takes. Answers how many rows
 * were treated as copies.
 */
export async function flagRowsStoredMeanwhile(
  tx: EntityManager,
  workspaceId: string,
  trashedAt: ReadonlyMap<string, Date>,
): Promise<number> {
  if (trashedAt.size === 0) return 0;
  await lookAlikeLock(tx, workspaceId);
  const standIns = new Set(
    (
      (await tx.query(
        `SELECT DISTINCT duplicate_of_id AS id FROM transactions
          WHERE workspace_id = $1 AND is_duplicate = true AND duplicate_of_id IS NOT NULL
            AND duplicate_match_type LIKE 'trashed%'`,
        [workspaceId],
      )) as Array<{ id: string }>
    ).map(row => row.id),
  );
  const flaggable = (row: Transaction) =>
    !(row.isVerified || row.taxLocked || row.transferPairId || standIns.has(row.id));
  const dedupe = new CrossStatementDeduplicationService(tx.getRepository(Transaction));
  let flagged = 0;
  for (const [statementId, since] of trashedAt) {
    // One clock: the cutoff is compared in SQL, in the database's own time zone.
    const eligible = new Set(
      (
        (await tx.query(
          `SELECT t.id FROM transactions t LEFT JOIN statements s ON s.id = t.statement_id
            WHERE t.workspace_id = $1 AND t.is_duplicate = false
              AND (t.created_at >= ($2::timestamptz AT TIME ZONE current_setting('TimeZone'))
                OR s.updated_at >= ($2::timestamptz AT TIME ZONE current_setting('TimeZone')))`,
          [workspaceId, since],
        )) as Array<{ id: string }>
      ).map(row => row.id),
    );
    const groups = await dedupe.findDuplicates(
      workspaceId,
      statementId,
      LOOK_ALIKE_THRESHOLD,
      undefined,
      true,
      row => eligible.has(row.id),
    );
    for (const { master, duplicates } of groups) {
      const [other] = duplicates;
      if (!other) continue;
      const pair = [master, other.transaction].filter(flaggable);
      if (pair.length === 0) continue;
      const copy = pair.sort((a, b) => +b.createdAt - +a.createdAt)[0];
      const original = copy === master ? other.transaction : master;
      const result = await tx.getRepository(Transaction).update(
        { id: copy.id, workspaceId, isDuplicate: false },
        {
          isDuplicate: true,
          duplicateOfId: original.id,
          duplicateConfidence: roundToScale(other.similarity),
          duplicateMatchType: other.matchType,
        },
      );
      if (!result.affected) continue;
      flagged += result.affected;
      // Rows that were its copies follow it to the row that counts.
      await tx.query(
        `UPDATE transactions SET duplicate_of_id = $3
          WHERE workspace_id = $1 AND duplicate_of_id = $2 AND is_duplicate = true AND id <> $3`,
        [workspaceId, copy.id, original.id],
      );
    }
  }
  return flagged;
}
