import { ConflictException } from '@nestjs/common';
import type { EventEmitter2 } from '@nestjs/event-emitter';
import { In, IsNull, type Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import type { Receipt } from '../../entities/receipt.entity';
import type { Transaction } from '../../entities/transaction.entity';
import { receiptForApprove } from '../receipts/helpers/receipt-for-approve';
import type { TransactionsService } from '../transactions/transactions.service';
import { afterApproval } from './after-approval';

/**
 * Confirms rows in Review through the ordinary update, then settles what follows
 * (`afterApproval`). Another member's private row is theirs to confirm: the
 * update skips it.
 */
export async function confirmReviewRows(
  deps: {
    receipts: Repository<Receipt>;
    transactions: Repository<Transaction>;
    transactionsService: Pick<TransactionsService, 'bulkUpdateRows'>;
    events: EventEmitter2 | undefined;
  },
  workspaceId: string,
  userId: string,
  viewerMemberId: string | null,
  ids: string[],
  categoryId?: string,
): Promise<{ approved: number }> {
  const scans = await holdWithheldScans(deps, workspaceId, viewerMemberId, ids);
  const confirmed = await deps.transactionsService.bulkUpdateRows(
    workspaceId,
    userId,
    scans.ids.map(id => ({
      id,
      updates: { isVerified: true, ...(categoryId ? { categoryId } : {}) },
    })),
    viewerMemberId,
  );
  await afterApproval(deps.receipts, deps.events, workspaceId, confirmed, scans.receipts);
  return { approved: confirmed.updated.length };
}

/**
 * Before rows are confirmed in Review: a scan whose receipt may already be paid
 * by a private row the viewer cannot read keeps its row waiting, or the
 * purchase would count twice. With nothing else to confirm, the refusal says
 * why. `receipts` carries, for the row's owner, the match to settle onto.
 */
async function holdWithheldScans(
  repositories: { receipts: Repository<Receipt>; transactions: Repository<Transaction> },
  workspaceId: string,
  viewerMemberId: string | null,
  ids: string[],
): Promise<{ ids: string[]; receipts: Map<string, Receipt> }> {
  const receipts = new Map<string, Receipt>();
  const rows = await repositories.transactions.find({
    where: { id: In(ids), workspaceId },
    select: { id: true, statementId: true },
  });
  const statementIds = rows.flatMap(row => (row.statementId ? [row.statementId] : []));
  if (statementIds.length === 0) return { ids, receipts };
  const scans = await repositories.receipts.find({
    where: { workspaceId, statementId: In(statementIds), transactionId: IsNull() },
  });
  const held = new Set<string | null>();
  for (const scan of scans) {
    try {
      const { manager } = repositories.receipts;
      receipts.set(scan.id, await receiptForApprove(manager, scan, undefined, viewerMemberId));
    } catch (error) {
      if (!(error instanceof ConflictException)) throw error;
      held.add(scan.statementId);
    }
  }
  const heldRows = new Set(rows.filter(row => held.has(row.statementId)).map(row => row.id));
  const kept = ids.filter(id => !heldRows.has(id));
  if (heldRows.size > 0 && kept.length === 0) {
    throw new ConflictException(appError('RECEIPT_SUGGESTION_UNAVAILABLE'));
  }
  return { ids: kept, receipts };
}
