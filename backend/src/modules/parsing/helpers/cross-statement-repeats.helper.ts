import type { Logger } from '@nestjs/common';
import type { Repository } from 'typeorm';
import type { Statement } from '../../../entities/statement.entity';
import { Transaction } from '../../../entities/transaction.entity';
import type { CrossStatementDeduplicationService } from '../../transactions/services/cross-statement-deduplication.service';

/** How alike two rows of different statements must be to be asked about. */
const LOOK_ALIKE_THRESHOLD = 0.85;

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * After a previewed import is committed: the look-alike groups across
 * statements are flagged and counted on the statement.
 */
export async function flagPreviewRepeats(
  dedupe: CrossStatementDeduplicationService | undefined,
  statement: Statement,
  logger: Logger,
): Promise<void> {
  if (!(dedupe && statement.workspaceId)) return;
  logger.log(`Running cross-statement duplicate detection for ${statement.id}...`);
  try {
    const duplicateGroups = await dedupe.findDuplicates(
      statement.workspaceId,
      statement.id,
      LOOK_ALIKE_THRESHOLD,
    );

    if (duplicateGroups.length > 0) {
      const markedCount = await dedupe.markDuplicates(duplicateGroups);
      statement.parsingDetails = {
        ...(statement.parsingDetails || {}),
        crossStatementDuplicates: {
          groups: duplicateGroups.length,
          marked: markedCount,
        },
      };
    }
  } catch (dedupError) {
    logger.warn(`Cross-statement deduplication failed: ${messageOf(dedupError)}`);
  }
}

/**
 * After an uploaded (or synced) statement's rows are stored. The fingerprint
 * only catches a row repeated word for word; two exports of the same days
 * often word a payee differently. A new row that looks like one from another
 * statement is flagged as its duplicate, with how sure we are, and waits in
 * Review's duplicates: "Keep both" makes it an ordinary row again. Each older
 * row is the original of one new row at most. Nothing is
 * counted either way until someone approves it, and the older row is left as
 * it is. A failure costs only the flags, never the import.
 */
export async function flagStatementLookAlikes(
  dedupe: CrossStatementDeduplicationService | undefined,
  transactions: Repository<Transaction>,
  statement: Statement,
  logger: Logger,
): Promise<number> {
  const workspaceId = statement.workspaceId;
  if (!(dedupe && workspaceId)) return 0;
  try {
    return await transactions.manager.transaction(async manager => {
      // Two overlapping statements read at once would each flag the other's
      // row, leaving the payment counted nowhere: one pass per workspace at a
      // time, each reading what the one before it wrote.
      await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
        `look-alikes:${workspaceId}`,
      ]);
      const groups = await dedupe.findDuplicates(
        workspaceId,
        statement.id,
        LOOK_ALIKE_THRESHOLD,
        undefined,
        true,
      );
      let flagged = 0;
      for (const { master, duplicates } of groups) {
        const [original] = duplicates;
        if (!original || master.taxLocked) continue;
        const result = await manager.getRepository(Transaction).update(
          { id: master.id, workspaceId, isDuplicate: false },
          {
            isDuplicate: true,
            duplicateOfId: original.transaction.id,
            duplicateConfidence: Math.round(original.similarity * 100) / 100,
            duplicateMatchType: original.matchType,
          },
        );
        flagged += result.affected ?? 0;
      }
      if (flagged > 0)
        logger.log(`[${statement.id}] ${flagged} rows look like rows already stored`);
      return flagged;
    });
  } catch (error) {
    logger.warn(`[${statement.id}] Look-alike check failed: ${messageOf(error)}`);
    return 0;
  }
}
