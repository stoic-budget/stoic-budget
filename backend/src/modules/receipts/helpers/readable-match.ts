import { In, type Repository } from 'typeorm';
import { canReadPrivate } from '../../../common/utils/transaction-privacy.util';
import type { Category } from '../../../entities/category.entity';
import type { Receipt } from '../../../entities/receipt.entity';
import type { Transaction } from '../../../entities/transaction.entity';
import { attachReceiptCategories, type ReceiptWithCategory } from './attach-receipt-categories';

/** Of these rows of the workspace, the ids `viewerMemberId` may not read: another member's private rows. */
export async function unreadableRowIds(
  transactions: Repository<Transaction>,
  workspaceId: string,
  ids: string[],
  viewerMemberId: string | null,
): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await transactions.find({
    where: { id: In([...new Set(ids)]), workspaceId },
    select: { id: true, isPrivate: true, ownerMemberId: true },
  });
  return new Set(rows.filter(row => !canReadPrivate(row, viewerMemberId)).map(row => row.id));
}

/**
 * Blanks, on receipts about to be answered, a stored suggestion naming a row
 * `viewerMemberId` may not read (#1795): the id is its owner's to keep, and an
 * approve would refuse the row anyway. One query for the whole page. Only for
 * reads: a receipt saved afterwards would lose its uploader's suggestion.
 */
export async function hideUnreadableMatches(
  receipts: Receipt[],
  transactions: Repository<Transaction>,
  workspaceId: string,
  viewerMemberId: string | null,
): Promise<void> {
  const ids = receipts.flatMap(receipt => receipt.metadata?.transactionMatch?.transactionIds ?? []);
  const hidden = await unreadableRowIds(transactions, workspaceId, ids, viewerMemberId);
  if (hidden.size === 0) return;
  for (const receipt of receipts) {
    if (receipt.metadata?.transactionMatch?.transactionIds?.some(id => hidden.has(id))) {
      receipt.metadata = { ...receipt.metadata, transactionMatch: null };
    }
  }
}

/**
 * A copy of a receipt a write answers (an edit, a location, an upload, an
 * approve), as `viewerMemberId` may read it: no suggestion, and no booked
 * row's id, naming another member's private row. A copy, with the same class,
 * so the stored row and anyone still holding it keep both.
 */
export async function receiptAsSeen<T extends Receipt>(
  receipt: T,
  transactions: Repository<Transaction>,
  viewerMemberId: string | null,
): Promise<T> {
  const copy: T = Object.assign(Object.create(Object.getPrototypeOf(receipt)), receipt);
  const matched = copy.metadata?.transactionMatch?.transactionIds ?? [];
  const booked = copy.transactionId ? [copy.transactionId] : [];
  const ids = [...matched, ...booked];
  const hidden = await unreadableRowIds(transactions, receipt.workspaceId, ids, viewerMemberId);
  if (matched.some(id => hidden.has(id))) {
    copy.metadata = { ...copy.metadata, transactionMatch: null };
  }
  if (copy.transactionId && hidden.has(copy.transactionId)) {
    copy.transactionId = null;
    if (copy.transaction) copy.transaction = null;
  }
  return copy;
}

/** Receipts as `viewerMemberId` reads them: the category looked up, no suggestion they may not read. */
export async function receiptsAsSeen(
  receipts: Receipt[],
  repos: { categories: Repository<Category>; transactions: Repository<Transaction> },
  workspaceId: string,
  viewerMemberId: string | null,
): Promise<ReceiptWithCategory[]> {
  await hideUnreadableMatches(receipts, repos.transactions, workspaceId, viewerMemberId);
  return attachReceiptCategories(receipts, repos.categories, workspaceId);
}
