import type { EntityManager } from 'typeorm';
import { Transaction } from '../../../entities/transaction.entity';
import { CrossStatementDeduplicationService } from '../services/cross-statement-deduplication.service';

/** The same bar an upload's look-alike pass uses (`flagStatementLookAlikes`). */
const LOOK_ALIKE_THRESHOLD = 0.85;

/**
 * Statements back from the trash: rows stored while they were away, worded
 * differently from rows that count again (a second export of the same days),
 * would count beside them. The rows stored since `trashedAt` are looked at with
 * the pass an upload runs, and a match is flagged as a copy of the restored row
 * (the restored row stays counted, the later one waits in Review's duplicates).
 * Rows stored before the trash were compared when they came in, and a "keep
 * both" then stands. A row on a filed return, in a transfer, or standing in for
 * a row in the trash is left alone, so nothing is made to count nowhere.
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
  await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
    `look-alikes:${workspaceId}`,
  ]);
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
  const dedupe = new CrossStatementDeduplicationService(tx.getRepository(Transaction));
  let flagged = 0;
  for (const [statementId, since] of trashedAt) {
    const groups = await dedupe.findDuplicates(
      workspaceId,
      statementId,
      LOOK_ALIKE_THRESHOLD,
      undefined,
      true,
      row =>
        row.createdAt >= since && !row.taxLocked && !row.transferPairId && !standIns.has(row.id),
    );
    for (const { master, duplicates } of groups) {
      const [later] = duplicates;
      if (!later) continue;
      const result = await tx.getRepository(Transaction).update(
        { id: later.transaction.id, workspaceId, isDuplicate: false },
        {
          isDuplicate: true,
          duplicateOfId: master.id,
          duplicateConfidence: Math.round(later.similarity * 100) / 100,
          duplicateMatchType: later.matchType,
        },
      );
      if (!result.affected) continue;
      flagged += result.affected;
      // Rows that were its copies follow it to the row that counts.
      await tx.query(
        `UPDATE transactions SET duplicate_of_id = $3
          WHERE workspace_id = $1 AND duplicate_of_id = $2 AND is_duplicate = true AND id <> $3`,
        [workspaceId, later.transaction.id, master.id],
      );
    }
  }
  return flagged;
}
