import { BadRequestException, NotFoundException } from '@nestjs/common';
import { appError } from '../../../common/errors/app-error';
import { canReadPrivate } from '../../../common/utils/transaction-privacy.util';
import {
  type Transaction,
  TransactionType,
  TransferPairKind,
} from '../../../entities/transaction.entity';

/**
 * A balance adjustment is a one-leg pair: the pair is what keeps it out of
 * spending. Splitting it would leave only the first part paired, and
 * unlinking it would turn all of it into spending; deleting it is the undo.
 */
const isAdjustment = (row: Pick<Transaction, 'transferPairKind'>) =>
  row.transferPairKind === TransferPairKind.ADJUSTMENT;

/** Before a split: not split already, and not a balance adjustment. */
export function assertSplitAllowed(row: Pick<Transaction, 'splitGroupId' | 'transferPairKind'>) {
  if (row.splitGroupId) {
    throw new BadRequestException(appError('TRANSACTION_ALREADY_SPLIT'));
  }
  if (isAdjustment(row)) {
    throw new BadRequestException(appError('TRANSACTION_SPLIT_ADJUSTMENT'));
  }
}

/**
 * Before editing: another member's private row is not found, as it reads
 * elsewhere (common/utils/private-row-writes.util). And an adjustment takes no
 * category and no tax mark. Either would put it in the tax figures and the
 * ledger's profit and loss; the database clears them anyway (trigger
 * TRG_transactions_adjustment_uncategorised).
 *
 * Only a crypto row is counted as income or spending by hand, and not a
 * transfer leg (a swap, a move between own wallets or to an exchange) nor one
 * without an amount (no price for its day): there is nothing to count. Not
 * counting it is always allowed. A bulk edit skips the refused rows.
 */
export function assertEditAllowed(
  row: Pick<
    Transaction,
    | 'transferPairKind'
    | 'isPrivate'
    | 'ownerMemberId'
    | 'cryptoWalletId'
    | 'transferPairId'
    | 'amount'
    | 'transactionType'
  >,
  dto: {
    categoryId?: string | null;
    taxRelevant?: boolean | null;
    countsAsFlow?: boolean;
    movedToOwnAccount?: boolean;
  },
  viewerMemberId: string | null,
) {
  if (!canReadPrivate(row, viewerMemberId)) {
    throw new NotFoundException(appError('TRANSACTION_NOT_FOUND'));
  }
  if (isAdjustment(row) && (dto.categoryId || dto.taxRelevant)) {
    throw new BadRequestException(appError('TRANSACTION_ADJUSTMENT_CATEGORY'));
  }
  if (dto.countsAsFlow === true && !canCountAsFlow(row)) {
    throw new BadRequestException(appError('TRANSACTION_COUNTS_AS_FLOW_REFUSED'));
  }
  if (dto.movedToOwnAccount === true && !canMoveToOwnAccount(row)) {
    throw new BadRequestException(appError('TRANSACTION_OWN_MOVE_REFUSED'));
  }
}

/** An expense that is not a transfer leg or a crypto row: money out that a person may call a move to their own account. */
export function canMoveToOwnAccount(
  row: Pick<Transaction, 'transactionType' | 'transferPairId' | 'cryptoWalletId'>,
): boolean {
  return (
    row.transactionType === TransactionType.EXPENSE && !row.transferPairId && !row.cryptoWalletId
  );
}

/** A crypto row with an amount, not a transfer leg: one a person may count as income or spending. */
export function canCountAsFlow(
  row: Pick<Transaction, 'cryptoWalletId' | 'transferPairId' | 'amount'>,
): boolean {
  return Boolean(row.cryptoWalletId) && !row.transferPairId && row.amount !== null;
}

/** Before unlinking a transfer: a pair, and not a balance adjustment. */
export function assertUnlinkAllowed(row: Pick<Transaction, 'transferPairId' | 'transferPairKind'>) {
  if (!row.transferPairId) {
    throw new BadRequestException(appError('TRANSACTION_NOT_TRANSFER'));
  }
  if (isAdjustment(row)) {
    throw new BadRequestException(appError('TRANSACTION_UNLINK_ADJUSTMENT'));
  }
}
