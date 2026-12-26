import { ConflictException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { appError, type ErrorCode } from '../../../common/errors/app-error';
import { onlyFlows } from '../../../common/utils/counted-transactions.util';
import { canReadPrivate } from '../../../common/utils/transaction-privacy.util';
import type { Receipt } from '../../../entities/receipt.entity';
import { Statement, StatementStatus } from '../../../entities/statement.entity';
import { Transaction } from '../../../entities/transaction.entity';
import { unreadableRowIds } from './readable-match';

type Target = Pick<
  Transaction,
  | 'id'
  | 'isPrivate'
  | 'ownerMemberId'
  | 'isDuplicate'
  | 'transferPairId'
  | 'splitGroupId'
  | 'transactionType'
  | 'isPending'
  | 'statementId'
  | 'workspaceId'
>;

/** Why a row on this statement counts nowhere, or null when it counts. */
async function statementRefusal(manager: EntityManager, target: Target): Promise<ErrorCode | null> {
  if (!target.statementId) return null;
  // A trashed statement keeps its row, with `deletedAt` set (a plain column, so a find returns it).
  const statement = await manager.getRepository(Statement).findOne({
    where: { id: target.statementId, workspaceId: target.workspaceId },
    select: { id: true, status: true, deletedAt: true },
  });
  if (statement?.deletedAt) return 'RECEIPT_ATTACH_TARGET_STATEMENT_TRASHED';
  if (statement?.status === StatementStatus.PROCESSING) {
    return 'RECEIPT_ATTACH_TARGET_STATEMENT_READING';
  }
  if (statement?.status === StatementStatus.ERROR) return 'RECEIPT_ATTACH_TARGET_STATEMENT_FAILED';
  return null;
}

/**
 * Whether the row, once confirmed, is in the income and spending figures: a
 * crypto wallet row the person does not count is not, nor a fee or interest row
 * whose payment no longer counts.
 */
async function countsAsMoney(manager: EntityManager, target: Target): Promise<boolean> {
  const row = manager
    .getRepository(Transaction)
    .createQueryBuilder('t')
    .where('t.id = :id AND t.workspaceId = :workspaceId', {
      id: target.id,
      workspaceId: target.workspaceId,
    });
  return onlyFlows(row, 't', { includeUnconfirmed: true, includeExcluded: true }).getExists();
}

/** Why a row the receipt would attach to counts nowhere or is no payment it documents, or null. */
async function refusal(
  manager: EntityManager,
  target: Target,
  receipt: Pick<Receipt, 'parsedData'>,
): Promise<ErrorCode | null> {
  const direction = receipt.parsedData?.transactionType;
  return target.isDuplicate
    ? 'RECEIPT_ATTACH_TARGET_DUPLICATE'
    : target.transferPairId
      ? 'RECEIPT_ATTACH_TARGET_TRANSFER'
      : target.splitGroupId
        ? 'RECEIPT_ATTACH_TARGET_SPLIT_PART'
        : (direction === 'expense' || direction === 'income') &&
            target.transactionType !== direction
          ? 'RECEIPT_ATTACH_TARGET_OTHER_DIRECTION'
          : target.isPending
            ? 'RECEIPT_ATTACH_TARGET_PENDING'
            : ((await statementRefusal(manager, target)) ??
              ((await countsAsMoney(manager, target))
                ? null
                : 'RECEIPT_ATTACH_TARGET_NOT_COUNTED'));
}

/**
 * The stored suggestion's row, when an approve names none (Review's one-click
 * approve, bulk approve, MCP without a row). It is used only when the viewer
 * may read every row it names and the row passes the checks a picked row does;
 * otherwise the approve is refused, never booked as a new expense, which would
 * count the payment twice once its bank row counts. Readability is checked
 * first, so a member never learns the state of a row they may not read. No
 * refusal names the row.
 */
async function storedSuggestionRow<T extends Target>(
  manager: EntityManager,
  target: T | null,
  receipt: Pick<Receipt, 'parsedData' | 'metadata' | 'workspaceId'>,
  viewerMemberId: string | null,
): Promise<T> {
  // The row in hand is checked as it is; only the suggestion's other rows are looked up.
  const others = (receipt.metadata?.transactionMatch?.transactionIds ?? []).filter(
    id => id !== target?.id,
  );
  const transactions = manager.getRepository(Transaction);
  const unreadable = await unreadableRowIds(
    transactions,
    receipt.workspaceId,
    others,
    viewerMemberId,
  );
  if (unreadable.size > 0 || (target && !canReadPrivate(target, viewerMemberId))) {
    throw new ConflictException(appError('RECEIPT_SUGGESTION_UNAVAILABLE'));
  }
  const code = target ? await refusal(manager, target, receipt) : 'gone';
  // A row still pending will count once the bank books it: booking the receipt new would count it twice.
  if (code === 'RECEIPT_ATTACH_TARGET_PENDING') {
    throw new ConflictException(appError('RECEIPT_SUGGESTION_PENDING'));
  }
  if (!target || code) {
    throw new ConflictException(appError('RECEIPT_SUGGESTION_STALE'));
  }
  return target;
}

/**
 * The row an approve may attach the receipt to. Another member's private row
 * picked by hand is not found: its category is its owner's. A row picked by
 * hand (`attachTo`) that the picker never offers is refused by name (#1795): a
 * duplicate counts nowhere, a transfer leg is money moved between own accounts,
 * a split part is a share of a payment, a row going the other way is another
 * payment, and a row pending at the bank, on a statement still being read, one
 * that could not be read or one in the trash counts nowhere, so the receipt
 * would be approved onto nothing. A stale page or an MCP call could still send
 * one. With no row named, the stored suggestion goes through the same checks.
 */
export async function attachableRow<T extends Target>(
  manager: EntityManager,
  target: T | null,
  receipt: Pick<Receipt, 'parsedData' | 'metadata' | 'workspaceId'>,
  options: { attachTo?: string | null; viewerMemberId?: string | null },
): Promise<T> {
  const viewerMemberId = options.viewerMemberId ?? null;
  if (options.attachTo === undefined) {
    return storedSuggestionRow(manager, target, receipt, viewerMemberId);
  }
  if (!(target && canReadPrivate(target, viewerMemberId))) {
    throw new NotFoundException(appError('RECEIPT_ATTACH_TARGET_NOT_FOUND'));
  }
  const code = await refusal(manager, target, receipt);
  if (code) {
    throw new ConflictException(appError(code));
  }
  return target;
}
