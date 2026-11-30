import { NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import type { Transaction } from '../../entities/transaction.entity';
import { DuplicateDecision } from './dto/review-inbox.dto';

/**
 * A person's answer about a suspected duplicate, from Review or from a bot
 * button: "keep" makes it an ordinary row again, "confirm" leaves it flagged
 * and excluded and stops the asking.
 */
export async function resolveDuplicate(
  transactions: Repository<Transaction>,
  /** `unmarkDuplicate` (transactions/helpers), or the service that wraps it. */
  unmark: (id: string, workspaceId: string) => Promise<unknown>,
  workspaceId: string,
  id: string,
  decision: DuplicateDecision,
): Promise<{ id: string; isDuplicate: boolean }> {
  const row = await transactions.findOne({
    // Rows flagged before in-file repeats were told apart have no original; Keep must still work.
    where: { id, workspaceId, isDuplicate: true },
  });
  if (!row) {
    throw new NotFoundException(appError('REVIEW_DUPLICATE_NOT_FOUND'));
  }
  if (decision === DuplicateDecision.KEEP) {
    await unmark(id, workspaceId);
    return { id, isDuplicate: false };
  }
  await transactions.update({ id, workspaceId }, { isVerified: true });
  return { id, isDuplicate: true };
}
