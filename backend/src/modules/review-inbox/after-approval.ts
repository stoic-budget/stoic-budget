import type { EventEmitter2 } from '@nestjs/event-emitter';
import { In, IsNull, type Repository } from 'typeorm';
import type { Receipt } from '../../entities/receipt.entity';
import type { Transaction } from '../../entities/transaction.entity';
import { emitPosted } from '../transactions/helpers/emit-posted';
import { type HeldRows, heldRows } from '../transactions/helpers/held-statement';
import { approveScanReceipt } from './scan-receipt-close';

/**
 * What follows confirming rows in Review. A confirmed scan row settles its
 * receipt, the way approving the receipt settles the row; otherwise the
 * receipt would still read as waiting. Then the rows that count from now on
 * are announced (`transactions.posted`, #663): the confirmed ones (`postedIds`)
 * less a scan's row that became its bank row's duplicate, plus a bank row it
 * confirmed. Announced only now: before, a scan and its bank row both counted,
 * and a budget measured the one payment twice.
 *
 * Answers the bank rows left waiting because their statement is held for a
 * check (#1770), so the caller can say so.
 */
export async function afterApproval(
  receipts: Repository<Receipt>,
  events: EventEmitter2 | undefined,
  { workspaceId, viewerMemberId }: { workspaceId: string; viewerMemberId: string | null },
  { updated: rows, postedIds }: { updated: Transaction[]; postedIds: string[] },
  asViewer = new Map<string, Receipt>(),
): Promise<HeldRows> {
  const posted = new Set(postedIds);
  const waiting: string[] = [];
  const rowByStatement = new Map(
    rows.filter(row => row.statementId).map(row => [row.statementId as string, row.id]),
  );
  if (rowByStatement.size > 0) {
    const scans = await receipts.find({
      select: { id: true, statementId: true, metadata: true },
      where: { workspaceId, statementId: In([...rowByStatement.keys()]), transactionId: IsNull() },
    });
    for (const receipt of scans) {
      // A receipt matched to a bank row documents that row; the scan's is its duplicate (#687).
      const scanRowId = rowByStatement.get(receipt.statementId as string) as string;
      const target = await approveScanReceipt(
        receipts.manager,
        workspaceId,
        asViewer.get(receipt.id) ?? receipt,
        scanRowId,
        events,
      );
      if (target.mode === 'attached_to_bank_row') posted.delete(scanRowId);
      if (target.confirmed) posted.add(target.transactionId);
      else if (target.mode === 'attached_to_bank_row') waiting.push(target.transactionId);
    }
  }
  emitPosted(events, workspaceId, [...posted]);
  return heldRows(receipts.manager, workspaceId, waiting, viewerMemberId);
}
