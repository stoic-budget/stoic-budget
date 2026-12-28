import type { Logger } from '@nestjs/common';
import type { EventEmitter2 } from '@nestjs/event-emitter';
import type { Receipt } from '../../entities/receipt.entity';
import type { Transaction } from '../../entities/transaction.entity';
import {
  type ReceiptApprovedEvent,
  transactionCreatedEvent,
} from '../notifications/events/notification-events';
import { emitPosted } from '../transactions/helpers/emit-posted';

/**
 * What approving a receipt tells the rest of the app. A row it booked is new;
 * a row it attached to (a bank row, or its scan's own) that was waiting is
 * confirmed by it and starts counting, as one approved in Review does (#663).
 */
export function announceReceiptApproval(
  events: EventEmitter2,
  logger: Logger,
  result: {
    receipt: Receipt;
    transaction: Transaction;
    created: boolean;
    attached: boolean;
    mode: ReceiptApprovedEvent['mode'] | null;
    confirmed?: boolean;
  } | null,
): void {
  if (!result?.mode) return;
  events
    .emitAsync('receipt.approved', {
      workspaceId: result.receipt.workspaceId,
      receiptId: result.receipt.id,
      transactionId: result.transaction.id,
      mode: result.mode,
    } satisfies ReceiptApprovedEvent)
    .catch(err => logger.error('Failed to emit receipt.approved event', err));
  if (result.created) {
    events.emit(
      'transaction.created',
      transactionCreatedEvent(result.transaction, 'receipt_approval'),
    );
  }
  // Only a row that was waiting starts counting; a bank row confirmed before already does.
  if (result.attached && result.confirmed) {
    emitPosted(events, result.receipt.workspaceId, [result.transaction.id]);
  }
}

/**
 * What `POST /receipts/:id/approve` answers. `rowHeld`: the waiting row it was attached to
 * stays waiting, since its statement is held for a check (#1770); a row it confirms, or one
 * confirmed before, is not held.
 */
export function approvalAnswer(result: {
  receipt: Receipt;
  transaction: Transaction;
  attached: boolean;
  confirmed?: boolean;
}): { receipt: Receipt; transaction: Transaction; attached: boolean; rowHeld: boolean } {
  const { receipt, transaction, attached, confirmed } = result;
  return {
    receipt,
    transaction,
    attached,
    rowHeld: attached && !transaction.isVerified && !confirmed,
  };
}
