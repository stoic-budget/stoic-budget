import { ConflictException } from '@nestjs/common';
import { In, IsNull, type Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import type { Receipt } from '../../entities/receipt.entity';
import { Transaction } from '../../entities/transaction.entity';
import { receiptForApprove } from '../receipts/helpers/receipt-for-approve';

/**
 * Before rows are confirmed in Review: a scan whose receipt may already be paid
 * by a private row the viewer cannot read keeps its row waiting, or the
 * purchase would count twice. With nothing else to confirm, the refusal says
 * why. `receipts` carries, for the row's owner, the match to settle onto.
 */
export async function holdWithheldScans(
  receiptRepository: Repository<Receipt>,
  workspaceId: string,
  viewerMemberId: string | null,
  ids: string[],
): Promise<{ ids: string[]; receipts: Map<string, Receipt> }> {
  const { manager } = receiptRepository;
  const receipts = new Map<string, Receipt>();
  const rows = await manager.getRepository(Transaction).find({
    where: { id: In(ids), workspaceId },
    select: { id: true, statementId: true },
  });
  const statementIds = rows.flatMap(row => (row.statementId ? [row.statementId] : []));
  if (statementIds.length === 0) return { ids, receipts };
  const scans = await receiptRepository.find({
    where: { workspaceId, statementId: In(statementIds), transactionId: IsNull() },
  });
  const held = new Set<string | null>();
  for (const scan of scans) {
    try {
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
