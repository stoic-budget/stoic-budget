import { ConflictException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { appError, type ErrorCode } from '../../../common/errors/app-error';
import { canReadPrivate } from '../../../common/utils/transaction-privacy.util';
import type { Receipt } from '../../../entities/receipt.entity';
import { Statement, StatementStatus } from '../../../entities/statement.entity';
import type { Transaction } from '../../../entities/transaction.entity';

type Target = Pick<
  Transaction,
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
 * The row an approve may attach the receipt to. Another member's private row
 * is not found: its category is its owner's. A row picked by hand (`attachTo`)
 * that the picker never offers is refused by name (#1795): a duplicate counts
 * nowhere, a transfer leg is money moved between own accounts, a split part is
 * a share of a payment, a row going the other way is another payment, and a
 * row pending at the bank, on a statement still being read, one that could not
 * be read or one in the trash counts nowhere, so the receipt would be approved
 * onto nothing. A stale page or an MCP call could still send one.
 */
export async function attachableRow<T extends Target>(
  manager: EntityManager,
  target: T | null,
  receipt: Pick<Receipt, 'parsedData'>,
  options: { attachTo?: string | null; viewerMemberId?: string | null },
): Promise<T> {
  if (!(target && canReadPrivate(target, options.viewerMemberId ?? null))) {
    throw new NotFoundException(appError('RECEIPT_ATTACH_TARGET_NOT_FOUND'));
  }
  if (!options.attachTo) return target;
  const direction = receipt.parsedData?.transactionType;
  const code = target.isDuplicate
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
            : await statementRefusal(manager, target);
  if (code) {
    throw new ConflictException(appError(code));
  }
  return target;
}
