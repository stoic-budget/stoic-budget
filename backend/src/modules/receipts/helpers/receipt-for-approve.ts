import { ConflictException } from '@nestjs/common';
import { type EntityManager, In } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import { Receipt } from '../../../entities/receipt.entity';
import { Transaction } from '../../../entities/transaction.entity';
import { ReceiptMatchService } from '../services/receipt-match.service';
import { attachTarget } from './attach-target';
import { attachableRow } from './attachable-row';

type ScanRow = Pick<Transaction, 'id'> | null;
type ApproveOptions = { attachTo?: string | null; viewerMemberId?: string | null };

/** Whether any bank row the stored suggestion names is still there. */
async function suggestedRowLeft(
  manager: EntityManager,
  receipt: Receipt,
  scanTransaction: ScanRow,
): Promise<boolean> {
  const ids = receipt.metadata?.transactionMatch?.transactionIds ?? [];
  const bankRows = ids.filter(id => id !== scanTransaction?.id);
  return (
    bankRows.length > 0 &&
    manager.exists(Transaction, { where: { id: In(bankRows), workspaceId: receipt.workspaceId } })
  );
}

/**
 * The row an approve attaches to (`attachTarget`), and the receipt it is checked
 * against. With no row named, the match is worked out now when none is stored:
 * one a delete took away (its row read or converted again, #1884) or never
 * computed. A stored suggestion none of whose rows exists any more counts as
 * none: a deleted row never counts again, so nothing is booked twice. Otherwise
 * an approve that names no row (Review's one-click Approve, bulk approve, the
 * MCP tool) would book a second expense beside the row the receipt documents,
 * or be refused on every click. As for any suggestion, a row the approving
 * member cannot read that could be the purchase refuses the approve.
 */
export async function approveChoice(
  manager: EntityManager,
  receipt: Receipt,
  options: ApproveOptions,
  scanTransaction: ScanRow,
): Promise<{ asked: Receipt; attachTo: string | null }> {
  const viewer = options.viewerMemberId ?? null;
  let asked = await receiptForApprove(manager, receipt, options.attachTo, viewer);
  const unnamed = options.attachTo === undefined && !receipt.metadata?.transactionMatchWithheld;
  const stored = receipt.metadata?.transactionMatch?.transactionIds ?? [];
  if (
    unnamed &&
    (stored.length === 0 ||
      (attachTarget(undefined, receipt, scanTransaction) !== null &&
        !(await suggestedRowLeft(manager, receipt, scanTransaction))))
  ) {
    const matcher = new ReceiptMatchService(
      manager.getRepository(Transaction),
      manager.getRepository(Receipt),
    );
    const fresh = await matcher.suggestForApprove(receipt, viewer);
    if (fresh.withheld) {
      throw new ConflictException(appError('RECEIPT_SUGGESTION_UNAVAILABLE'));
    }
    asked = fresh.asked;
  }
  return { asked, attachTo: attachTarget(options.attachTo, asked, scanTransaction) };
}

/**
 * The row an approval attaches the receipt to, locked (after the receipt, as
 * every path takes them): a second approve aiming at the same row waits, then
 * finds it taken and is refused instead of attaching a second receipt. A match
 * the person did not pick that a delete removed meanwhile, while this approve
 * waited for its lock, says so; approving again works the match out anew.
 */
export async function lockAttachTarget(
  manager: EntityManager,
  attachTo: string,
  receipt: Receipt,
  options: ApproveOptions,
): Promise<Transaction> {
  const { workspaceId } = receipt;
  const found = await manager.getRepository(Transaction).findOne({
    where: { id: attachTo, workspaceId },
    lock: { mode: 'pessimistic_write' },
  });
  const unpicked = options.attachTo === undefined;
  if (!found && unpicked && !(await suggestedRowLeft(manager, receipt, null))) {
    throw new ConflictException(appError('RECEIPT_MATCH_REMOVED'));
  }
  // Another member's private row is not found; a row the picker never offers is refused.
  const target = await attachableRow(manager, found, receipt, options);
  const taken = await manager.getRepository(Receipt).findOne({
    where: { transactionId: attachTo, workspaceId },
    select: { id: true },
  });
  if (taken && taken.id !== receipt.id) {
    throw new ConflictException(appError('RECEIPT_TRANSACTION_TAKEN'));
  }
  return target;
}

/**
 * The receipt as an approve that names no row may act on it. Where its match
 * was withheld from the uploader, the match is worked out for this viewer: the
 * row's owner approves onto it, and one who cannot read a row that could be
 * the purchase is refused, since a new expense would count it twice. A copy, never to be saved: the stored receipt
 * names no row its uploader cannot read.
 */
export async function receiptForApprove(
  manager: EntityManager,
  receipt: Receipt,
  picked: string | null | undefined,
  viewerMemberId: string | null,
): Promise<Receipt> {
  if (picked !== undefined || !receipt.metadata?.transactionMatchWithheld) {
    return receipt;
  }
  const matcher = new ReceiptMatchService(
    manager.getRepository(Transaction),
    manager.getRepository(Receipt),
  );
  const { match, withheld } = await matcher.matchFor(receipt, viewerMemberId);
  if (withheld) {
    throw new ConflictException(appError('RECEIPT_SUGGESTION_UNAVAILABLE'));
  }
  return { ...receipt, metadata: { ...receipt.metadata, transactionMatch: match } } as Receipt;
}
