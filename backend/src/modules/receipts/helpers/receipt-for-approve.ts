import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import { Receipt } from '../../../entities/receipt.entity';
import { Transaction } from '../../../entities/transaction.entity';
import { ReceiptMatchService } from '../services/receipt-match.service';
import { attachTarget } from './attach-target';

/** The row an approve attaches to (`attachTarget`), and the receipt it is checked against. */
export async function approveChoice(
  manager: EntityManager,
  receipt: Receipt,
  options: { attachTo?: string | null; viewerMemberId?: string | null },
  scanTransaction: Pick<Transaction, 'id'> | null,
): Promise<{ asked: Receipt; attachTo: string | null }> {
  const viewer = options.viewerMemberId ?? null;
  const asked = await receiptForApprove(manager, receipt, options.attachTo, viewer);
  return { asked, attachTo: attachTarget(options.attachTo, asked, scanTransaction) };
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
