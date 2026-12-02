import type { Repository } from 'typeorm';
import { type Transaction, TransactionType } from '../../entities/transaction.entity';
import { unconfirmedRowsQuery } from '../review-inbox/review-queue.queries';
import { subscriptionVendorKey } from './subscription-dismissals';

/** How long a row waiting in Review holds its vendor's detection back. */
export const REVIEW_WAIT_DAYS = 30;

/**
 * Vendors with charges since `since` still waiting in Review, among rows that
 * came in during the last REVIEW_WAIT_DAYS. Detection judges a vendor once its
 * charges are all confirmed: from some of them a monthly charge reads as
 * quarterly, and a subscription of the wrong frequency is made (#663).
 * Confirming the rest announces them, and detection runs again. A row left
 * waiting longer is forgotten, not a reason to never detect the vendor.
 */
export async function vendorsWaitingInReview(
  transactions: Repository<Transaction>,
  workspaceId: string,
  since: Date,
  now: Date = new Date(),
): Promise<Set<string>> {
  const recent = new Date(now.getTime() - REVIEW_WAIT_DAYS * 86_400_000);
  const rows: Array<{ vendor: string | null }> = await unconfirmedRowsQuery(
    transactions,
    workspaceId,
  )
    .select('DISTINCT COALESCE(t.vendor_normalized, t.counterparty_name)', 'vendor')
    .andWhere('t.transaction_type = :type', { type: TransactionType.EXPENSE })
    .andWhere('t.transaction_date >= :since', { since })
    .andWhere('t.created_at >= :recent', { recent })
    .getRawMany();
  return new Set(rows.map(row => subscriptionVendorKey(row.vendor ?? '')).filter(Boolean));
}
