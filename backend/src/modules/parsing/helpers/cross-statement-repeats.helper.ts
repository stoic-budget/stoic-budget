import type { Logger } from '@nestjs/common';
import type { Repository } from 'typeorm';
import type { Statement } from '../../../entities/statement.entity';
import type { Transaction } from '../../../entities/transaction.entity';
import type {
  CrossStatementDeduplicationService,
  DuplicateCandidate,
} from '../../transactions/services/cross-statement-deduplication.service';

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
 * Review's duplicates: "Keep both" makes it an ordinary row again. Nothing is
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
    const groups = await dedupe.findDuplicates(workspaceId, statement.id, LOOK_ALIKE_THRESHOLD);
    let flagged = 0;
    for (const { master, duplicates } of groups) {
      const original = closestElsewhere(duplicates, statement.id);
      if (!original || master.taxLocked) continue;
      const result = await transactions.update(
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
    if (flagged > 0) logger.log(`[${statement.id}] ${flagged} rows look like rows already stored`);
    return flagged;
  } catch (error) {
    logger.warn(`[${statement.id}] Look-alike check failed: ${messageOf(error)}`);
    return 0;
  }
}

/** The most alike row from another statement (or entered by hand); a repeat inside one file is the fingerprint's. */
function closestElsewhere(
  candidates: DuplicateCandidate[],
  statementId: string,
): DuplicateCandidate | undefined {
  return candidates
    .filter(candidate => candidate.transaction.statementId !== statementId)
    .sort((a, b) => b.similarity - a.similarity)[0];
}
