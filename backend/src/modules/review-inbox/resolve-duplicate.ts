import { NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import type { Transaction } from '../../entities/transaction.entity';
import { unmarkDuplicate } from '../transactions/helpers/unmark-duplicate';
import { DuplicateDecision } from './dto/review-inbox.dto';

/**
 * A person's answer about a suspected duplicate, from Review or from a bot
 * button: "keep" makes it an ordinary row again, "confirm" leaves it flagged
 * and excluded and stops the asking. Each write applies only to a row still
 * waiting for an answer, so two answers at once (Yes and No tapped together)
 * cannot both win: the later one is "not found".
 */
export async function resolveDuplicate(
  transactions: Repository<Transaction>,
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
    await unmarkDuplicate(transactions, id, workspaceId, true);
    return { id, isDuplicate: false };
  }
  const result = await transactions.update(
    { id, workspaceId, isDuplicate: true, isVerified: false },
    { isVerified: true },
  );
  if (!result.affected) {
    throw new NotFoundException(appError('REVIEW_DUPLICATE_NOT_FOUND'));
  }
  return { id, isDuplicate: true };
}
