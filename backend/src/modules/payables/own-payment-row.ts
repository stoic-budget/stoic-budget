import { ConflictException } from '@nestjs/common';
import { type EntityManager, In, type Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { assertWritableRows } from '../../common/utils/private-row-writes.util';
import { assertRowsRemovable } from '../../common/utils/tax-lock.util';
import type { BookPayablePaymentBody } from '../../contracts';
import { ActorType, AuditAction, AuditEvent, EntityType } from '../../entities/audit-event.entity';
import type { Payable } from '../../entities/payable.entity';
import { PayablePayment } from '../../entities/payable-payment.entity';
import { Transaction } from '../../entities/transaction.entity';
import type { AuditService } from '../audit/audit.service';
import { approvalKept } from '../transactions/helpers/approved-copy';
import { flagBankCopy } from './bank-copy';
import { syncInvoiceTax } from './invoice-payment-tax';
import { moveCashPayment } from './payable-cash-payment';

/**
 * What follows a payment's deletion, in the same database transaction: the
 * bill's single link moves to a payment still there, `settle` works the bill's
 * totals out again, and the transaction the app booked itself for the payment
 * (paid from a wallet, or cash in hand) is deleted with it — left behind, that
 * money stays spent, and paying the bill again spends it twice.
 *
 * Only a row that is still the app's is deleted: no statement (never a bank
 * row), all its split parts with it, and none with loan interest split off
 * (left as it is). Rows flagged as its copies count again. A row on a filed
 * tax return refuses the undo.
 */
export async function afterPaymentRemoved<T>(
  manager: EntityManager,
  payment: PayablePayment,
  payable: Payable,
  settle: () => Promise<T>,
): Promise<T> {
  const { workspaceId } = payment;
  if (payment.transactionId && payable.linkedTransactionId === payment.transactionId) {
    const remaining = await manager
      .getRepository(PayablePayment)
      .find({ where: { payableId: payable.id, workspaceId } });
    payable.linkedTransactionId = remaining[0]?.transactionId ?? null;
  }
  const rows = manager.getRepository(Transaction);
  const ids =
    payment.ownTransaction && payment.transactionId
      ? await ownRows(rows, workspaceId, payment.transactionId)
      : [];
  if (ids.length > 0) {
    await assertRowsRemovable(rows, { workspaceId, id: In(ids) });
  }
  const result = await settle();
  if (ids.length > 0) {
    // Found before the delete: the database clears the link with the row.
    const copies = await copiesOf(rows, workspaceId, ids);
    await rows.delete({ workspaceId, id: In(ids) });
    await countAgain(rows, workspaceId, copies);
  }
  return result;
}

/** The rows flagged as copies of these. */
async function copiesOf(
  rows: Repository<Transaction>,
  workspaceId: string,
  ids: string[],
): Promise<string[]> {
  const copies = await rows.find({
    select: { id: true },
    where: { workspaceId, duplicateOfId: In(ids) },
  });
  return copies.map(copy => copy.id);
}

/**
 * The copies of the row on the account it left: they are copies no longer. One on the account it
 * moved to (the statement that showed where the money went) or on no account stays a copy, as does
 * one on a filed tax return or in a trashed statement.
 */
async function copiesLeftBehind(
  rows: Repository<Transaction>,
  workspaceId: string,
  id: string,
  from: string | null | undefined,
  to: string | null,
): Promise<string[]> {
  if (!from || from === to) return [];
  const copies = await rows
    .createQueryBuilder('copy')
    .leftJoin('copy.statement', 'statement')
    .select('copy.id')
    .where('copy.workspaceId = :workspaceId AND copy.duplicateOfId = :id', { workspaceId, id })
    .andWhere('copy.walletId = :from AND copy.taxLocked = false', { from })
    .andWhere('statement.deletedAt IS NULL')
    .getMany();
  return copies.map(copy => copy.id);
}

/** The trail's record of the last time the row left this account, if it ever did. */
async function lastLeaving(
  manager: EntityManager,
  workspaceId: string,
  id: string,
  account: string,
): Promise<AuditEvent | undefined> {
  const moves = await manager.getRepository(AuditEvent).find({
    select: { id: true, meta: true },
    where: { workspaceId, entityType: EntityType.TRANSACTION, entityId: id },
    order: { createdAt: 'DESC' },
  });
  return moves.find(move => move.meta?.leftAccount === account);
}

/**
 * The row is back on an account: the copies it released when it left are its copies again, or the
 * same money counts twice. Only those the trail names, so a row the person kept beside the payment
 * is never flagged.
 */
async function flagAgain(
  manager: EntityManager,
  workspaceId: string,
  id: string,
  account: string,
  left: AuditEvent,
): Promise<void> {
  const released = (left.meta?.releasedCopies ?? []) as string[];
  if (released.length === 0) return;
  await manager
    .getRepository(Transaction)
    .update(
      { workspaceId, id: In(released), walletId: account, isDuplicate: false, taxLocked: false },
      { isDuplicate: true, duplicateOfId: id, duplicateMatchType: 'manual_entry' },
    );
}

async function countAgain(
  rows: Repository<Transaction>,
  workspaceId: string,
  ids: string[],
): Promise<void> {
  if (ids.length === 0) return;
  await rows.update(
    { workspaceId, id: In(ids) },
    {
      isDuplicate: false,
      duplicateOfId: null,
      duplicateConfidence: null,
      duplicateMatchType: null,
      isVerified: approvalKept,
    },
  );
}

/** The row and its split parts, while every one is still the app's own; none otherwise. */
async function ownRows(
  rows: Repository<Transaction>,
  workspaceId: string,
  id: string,
): Promise<string[]> {
  const row = await rows.findOne({ where: { workspaceId, id } });
  if (!row) return [];
  const parts = row.splitGroupId
    ? await rows.find({ where: { workspaceId, splitGroupId: row.splitGroupId } })
    : [row];
  if (parts.some(part => part.statementId !== null)) return [];
  const ids = parts.map(part => part.id);
  const interest = await rows.count({ where: { workspaceId, loanInterestOfId: In(ids) } });
  return interest > 0 ? [] : ids;
}

/**
 * "Where did this money go", said again of a payment the app booked: its row changes account.
 * Another member's private row is theirs alone to move. Its copies on the account it left count
 * again (`copiesLeftBehind`), and the trail keeps what the row was.
 */
export async function moveOwnPayment(
  manager: EntityManager,
  payable: Payable,
  payment: PayablePayment,
  dto: BookPayablePaymentBody,
  by: { userId: string; memberId: string | null; audit?: AuditService },
): Promise<void> {
  if (!(dto.payFromWalletId || dto.inHand)) {
    throw new ConflictException(appError('PAYABLE_ALREADY_LINKED'));
  }
  const { workspaceId } = payable;
  await assertWritableRows(manager, workspaceId, [payment.transactionId as string], by.memberId);
  const walletId = dto.payFromWalletId ?? null;
  const moved = await moveCashPayment(manager, payable, payment, walletId, dto.walletAmount);
  const rows = manager.getRepository(Transaction);
  const { id, walletId: to } = moved.after;
  const from = moved.before.walletId;
  const released = await copiesLeftBehind(rows, workspaceId, id, from, to);
  await countAgain(rows, workspaceId, released);
  const left = to ? await lastLeaving(manager, workspaceId, id, to) : null;
  if (to && to !== from && left) await flagAgain(manager, workspaceId, id, to, left);
  if (to && (to !== from || Number(moved.before.amount) !== Number(moved.after.amount))) {
    await flagBankCopy(manager, workspaceId, id, left?.id ?? null);
  }
  await by.audit?.createEvent(
    {
      workspaceId,
      actorType: ActorType.USER,
      actorId: by.userId,
      entityType: EntityType.TRANSACTION,
      entityId: id,
      action: AuditAction.UPDATE,
      diff: moved,
      // Read back by `flagAgain` when the row returns to the account.
      meta: from && from !== to ? { leftAccount: from, releasedCopies: released } : null,
      // Moved back in the form, where the guards and the tax run; an undo would skip them.
      isUndoable: false,
    },
    manager,
  );
  await syncInvoiceTax(manager, workspaceId, payable.id, [id]);
}

/** The payments of a bill, newest first, each with the account its transaction is on. */
export async function paymentsWithAccounts(
  payments: Repository<PayablePayment>,
  payableId: string,
  workspaceId: string,
) {
  const found = await payments.find({
    where: { payableId, workspaceId },
    relations: { transaction: true },
    order: { paidOn: 'DESC', createdAt: 'DESC' },
  });
  return found.map(({ transaction, ...payment }) => ({
    ...payment,
    walletId: transaction?.walletId ?? null,
    accountAmount: transaction ? String(transaction.amount) : null,
    accountCurrency: transaction?.currency ?? null,
  }));
}
