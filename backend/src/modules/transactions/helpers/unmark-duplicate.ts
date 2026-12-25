import { ConflictException, NotFoundException } from '@nestjs/common';
import { In, IsNull, Not, type Repository } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import { occurrenceFingerprint } from '../../../common/utils/fingerprint.util';
import { Statement } from '../../../entities/statement.entity';
import { Transaction } from '../../../entities/transaction.entity';
import { statementHeld } from './held-statement';

/** More repeats of one payment than any statement prints; past it the row keeps no fingerprint. */
const MAX_OCCURRENCE = 50;

/**
 * Counts a flagged row again, scoped to the caller's workspace.
 *
 * Only one counted row may hold a fingerprint (IDX_transactions_unique_fingerprint).
 * Kept beside a counted row with the same one, the kept row takes the next
 * free occurrence fingerprint (as `numberRepeats` would have given it), so a
 * later upload of the same rows still finds it. The rows sharing the
 * fingerprint are locked, so two Keeps at once cannot both take it.
 */
export async function unmarkDuplicate(
  repository: Repository<Transaction>,
  transactionId: string,
  workspaceId: string,
  /** Review's "keep": only while it still waits for an answer, so a "confirm" at the same moment cannot also win. */
  onlyUnanswered = false,
): Promise<Transaction> {
  await repository.manager.transaction(async manager => {
    const transactions = manager.getRepository(Transaction);
    const existing = await transactions.findOneBy({ id: transactionId, workspaceId });
    if (!existing) {
      throw new NotFoundException(appError('TRANSACTION_NOT_FOUND'));
    }
    // A row of a statement in the trash counts nowhere, and restoring the
    // statement settles its flags: counted now, it would count twice then.
    const trashed =
      existing.statementId &&
      (await manager.getRepository(Statement).exists({
        where: { id: existing.statementId, workspaceId, deletedAt: Not(IsNull()) },
      }));
    if (trashed) {
      throw new ConflictException(appError('TRANSACTION_IN_TRASH'));
    }
    const fingerprint = existing.fingerprint
      ? await freeFingerprint(transactions, existing.fingerprint, transactionId, workspaceId)
      : null;
    const unanswered = onlyUnanswered ? { isDuplicate: true, isVerified: false } : {};
    // A duplicate answered "yes" is marked confirmed; kept on a statement held for a check, it
    // waits in Review like the statement's other rows instead of counting (#1770).
    const held = await statementHeld(manager, workspaceId, existing.statementId);
    const result = await transactions.update(
      { id: transactionId, workspaceId, ...unanswered },
      {
        isDuplicate: false,
        duplicateOfId: null,
        duplicateConfidence: null,
        duplicateMatchType: null,
        fingerprint,
        ...(held ? { isVerified: false } : {}),
      },
    );
    if (onlyUnanswered && !result.affected) {
      throw new NotFoundException(appError('REVIEW_DUPLICATE_NOT_FOUND'));
    }
  });

  const transaction = await repository.findOneBy({ id: transactionId, workspaceId });
  if (!transaction) {
    throw new NotFoundException(appError('TRANSACTION_NOT_FOUND'));
  }
  return transaction;
}

async function freeFingerprint(
  transactions: Repository<Transaction>,
  base: string,
  transactionId: string,
  workspaceId: string,
): Promise<string | null> {
  const candidates = Array.from({ length: MAX_OCCURRENCE }, (_, index) =>
    occurrenceFingerprint(base, index + 1),
  );
  // Every row holding one of them is locked, this one too and in one order, so
  // two Keeps of rows sharing a fingerprint queue up instead of both taking it.
  const holders = await transactions.find({
    where: { workspaceId, fingerprint: In(candidates) },
    select: { id: true, fingerprint: true, isDuplicate: true },
    order: { id: 'ASC' },
    lock: { mode: 'pessimistic_write' },
  });
  const taken = new Set(
    holders.filter(row => row.id !== transactionId && !row.isDuplicate).map(row => row.fingerprint),
  );
  return candidates.find(candidate => !taken.has(candidate)) ?? null;
}
