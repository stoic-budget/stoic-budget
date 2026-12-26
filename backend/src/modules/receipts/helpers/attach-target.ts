import { ConflictException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import { canReadPrivate } from '../../../common/utils/transaction-privacy.util';
import { Receipt } from '../../../entities/receipt.entity';
import { Transaction } from '../../../entities/transaction.entity';
import { ReceiptMatchService } from '../services/receipt-match.service';

/**
 * The bank row an approval attaches the receipt to: the one picked (`null` is
 * "a new expense"), else the stored suggestion. A suggestion stored before the
 * match left a scan's own row out may still name that row; it is not a bank
 * row to attach to.
 */
export function attachTarget(
  picked: string | null | undefined,
  receipt: Pick<Receipt, 'metadata'>,
  scanTransaction: Pick<Transaction, 'id'> | null,
): string | null {
  if (picked !== undefined) {
    return picked;
  }
  const suggested = receipt.metadata?.transactionMatch?.transactionIds ?? [];
  return suggested.find(id => id !== scanTransaction?.id) ?? null;
}

/**
 * `attachTarget`, with the suggestion worked out now when none is stored: one a
 * delete took away (its row read or converted again, #1884) or never computed.
 * A stored suggestion whose row no longer exists (one stored before deletes
 * took suggestions away) counts as none. Otherwise an approve that names no row
 * (Review's one-click Approve, bulk approve, the MCP tool) would book a second
 * expense beside the row the receipt documents, as if the receipt page had
 * never been opened, or be refused on every click. Only rows `readableBy` may
 * read are considered: with none, the approve books a new expense. Runs in the
 * approve's transaction, with the receipt locked; the suggestion is saved with
 * the receipt, and a failure fails the approve.
 */
export async function attachTargetNow(
  manager: EntityManager,
  picked: string | null | undefined,
  receipt: Receipt,
  scanTransaction: Pick<Transaction, 'id'> | null,
  readableBy: string | null,
): Promise<string | null> {
  const stored = picked === undefined ? attachTarget(undefined, receipt, scanTransaction) : null;
  const storedGone =
    stored !== null &&
    !(await manager.exists(Transaction, {
      where: { id: stored, workspaceId: receipt.workspaceId },
    }));
  if (
    picked === undefined &&
    (storedGone || !receipt.metadata?.transactionMatch?.transactionIds?.length)
  ) {
    const matches = new ReceiptMatchService(
      manager.getRepository(Transaction),
      manager.getRepository(Receipt),
    );
    await matches.suggestForApprove(receipt, readableBy);
  }
  return attachTarget(picked, receipt, scanTransaction);
}

/**
 * The row an approval attaches the receipt to, locked (after the receipt, as
 * every path takes them): a second approve aiming at the same row waits, then
 * finds it taken and is refused instead of attaching a second receipt. Another
 * member's private row is not found here either: its category is its owner's.
 * A match the person did not pick (no `attachTo` in the approve's options) that
 * a delete removed meanwhile, while this approve waited for its lock, says so;
 * approving again works the match out anew and books the receipt.
 */
export async function lockAttachTarget(
  manager: EntityManager,
  attachTo: string,
  receipt: Pick<Receipt, 'id' | 'workspaceId'>,
  options: { attachTo?: string | null; viewerMemberId?: string | null },
): Promise<Transaction> {
  const { workspaceId } = receipt;
  const picked = options.attachTo !== undefined;
  const viewerMemberId = options.viewerMemberId ?? null;
  const target = await manager.getRepository(Transaction).findOne({
    where: { id: attachTo, workspaceId },
    lock: { mode: 'pessimistic_write' },
  });
  if (!(target || picked)) {
    throw new ConflictException(appError('RECEIPT_MATCH_REMOVED'));
  }
  if (!(target && canReadPrivate(target, viewerMemberId))) {
    throw new NotFoundException(appError('RECEIPT_ATTACH_TARGET_NOT_FOUND'));
  }
  const taken = await manager.getRepository(Receipt).findOne({
    where: { transactionId: attachTo, workspaceId },
    select: { id: true },
  });
  if (taken && taken.id !== receipt.id) {
    throw new ConflictException(appError('RECEIPT_TRANSACTION_TAKEN'));
  }
  return target;
}
