import type { Logger } from '@nestjs/common';
import type { Repository } from 'typeorm';
import type { Statement } from '../../../entities/statement.entity';
import type { Transaction } from '../../../entities/transaction.entity';
import { flagStatementLookAlikes } from '../../parsing/helpers/cross-statement-repeats.helper';
import { lockCopies } from '../../transactions/helpers/set-aside-rows';
import { CrossStatementDeduplicationService } from '../../transactions/services/cross-statement-deduplication.service';

type Flagged = {
  id: string;
  meanwhile: boolean;
  originalId: string;
  duplicateConfidence: string | null;
  duplicateMatchType: string | null;
};

/**
 * After a statement comes back from the trash: its rows meet the rows stored
 * meanwhile with the look-alike pass an upload runs, so a differently worded
 * export of the same days uploaded while it was in the trash (since
 * `trashedAt`) does not count beside it. The restored row keeps its place and
 * the look-alike becomes its copy (with how sure the pass was), unless the
 * look-alike is on a filed return, which keeps its place. A look-alike stored
 * before the trash counted beside it then and does again: the restore undoes
 * the trash, no more. A failure costs only the flags.
 */
export async function flagLookAlikesOnRestore(
  transactions: Repository<Transaction>,
  statement: Statement,
  trashedAt: Date,
  logger: Logger,
): Promise<void> {
  const workspaceId = statement.workspaceId;
  const counted = (await transactions.query(
    `SELECT id FROM transactions
      WHERE workspace_id = $1 AND statement_id = $2 AND is_duplicate = false`,
    [workspaceId, statement.id],
  )) as Array<{ id: string }>;
  if (counted.length === 0) return;
  await flagStatementLookAlikes(
    new CrossStatementDeduplicationService(transactions),
    transactions,
    statement,
    logger,
  );
  try {
    await transactions.manager.transaction(async tx => {
      await lockCopies(tx, workspaceId);
      const flagged = (await tx.query(
        `SELECT r.id, r.duplicate_of_id AS "originalId", o.created_at > $3 AS meanwhile,
                r.duplicate_confidence AS "duplicateConfidence",
                r.duplicate_match_type AS "duplicateMatchType", o.tax_locked AS "taxLocked"
           FROM transactions r
           JOIN transactions o ON o.id = r.duplicate_of_id AND o.workspace_id = r.workspace_id
          WHERE r.workspace_id = $1 AND r.id = ANY($2::uuid[]) AND r.is_duplicate = true
            AND o.is_duplicate = false
          ORDER BY r.id FOR UPDATE OF r, o`,
        [workspaceId, counted.map(row => row.id), trashedAt],
      )) as Array<Flagged & { taxLocked: boolean }>;
      for (const row of flagged.filter(found => !found.meanwhile)) {
        await tx.query(
          `UPDATE transactions SET is_duplicate = false, duplicate_of_id = NULL,
                  duplicate_confidence = NULL, duplicate_match_type = NULL
            WHERE workspace_id = $1 AND id = $2`,
          [workspaceId, row.id],
        );
      }
      for (const row of flagged.filter(found => found.meanwhile && !found.taxLocked)) {
        await tx.query(
          `UPDATE transactions SET is_duplicate = true, duplicate_of_id = $3,
                  duplicate_confidence = $4, duplicate_match_type = $5
            WHERE workspace_id = $1 AND id = $2`,
          [workspaceId, row.originalId, row.id, row.duplicateConfidence, row.duplicateMatchType],
        );
        await tx.query(
          `UPDATE transactions SET duplicate_of_id = $3
            WHERE workspace_id = $1 AND duplicate_of_id = $2 AND id <> $3`,
          [workspaceId, row.originalId, row.id],
        );
        await tx.query(
          `UPDATE transactions SET is_duplicate = false, duplicate_of_id = NULL,
                  duplicate_confidence = NULL, duplicate_match_type = NULL
            WHERE workspace_id = $1 AND id = $2`,
          [workspaceId, row.id],
        );
      }
    });
  } catch (error) {
    logger.warn(
      `[${statement.id}] Look-alikes after restore left as flagged: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}
