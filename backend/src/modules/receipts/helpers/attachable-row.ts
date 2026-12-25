import { ConflictException, NotFoundException } from '@nestjs/common';
import { appError } from '../../../common/errors/app-error';
import { canReadPrivate } from '../../../common/utils/transaction-privacy.util';
import type { Receipt } from '../../../entities/receipt.entity';
import type { Transaction } from '../../../entities/transaction.entity';

type Target = Pick<
  Transaction,
  | 'isPrivate'
  | 'ownerMemberId'
  | 'isDuplicate'
  | 'transferPairId'
  | 'splitGroupId'
  | 'transactionType'
>;

/**
 * Whether an approve may attach the receipt to `target`. Another member's
 * private row is not found: its category is its owner's. A row picked by hand
 * (`picked`) that the picker never offers is refused by name (#1795): a
 * duplicate counts nowhere, a transfer leg is money moved between own
 * accounts, a split part is a share of a payment, and a row going the other
 * way is another payment. A stale picker could still send one.
 */
export function assertAttachableRow<T extends Target>(
  target: T | null,
  receipt: Pick<Receipt, 'parsedData'>,
  viewerMemberId: string | null,
  picked: string | null | undefined,
): asserts target is T {
  if (!(target && canReadPrivate(target, viewerMemberId))) {
    throw new NotFoundException(appError('RECEIPT_ATTACH_TARGET_NOT_FOUND'));
  }
  if (!picked) return;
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
          : null;
  if (code) {
    throw new ConflictException(appError(code));
  }
}
