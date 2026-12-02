import type { EventEmitter2 } from '@nestjs/event-emitter';
import type { TransactionsPostedEvent } from '../../notifications/events/notification-events';

/**
 * Rows that start counting once confirmed, however they were confirmed: in
 * Review, by an edit, by a bulk edit, by approving the receipt that documents
 * them. Budgets warn, subscriptions are detected and linked, bills settle (#663).
 */
export function emitPosted(
  events: EventEmitter2 | undefined,
  workspaceId: string,
  transactionIds: string[],
): void {
  if (transactionIds.length === 0) return;
  events?.emit('transactions.posted', {
    workspaceId,
    transactionIds,
  } satisfies TransactionsPostedEvent);
}
