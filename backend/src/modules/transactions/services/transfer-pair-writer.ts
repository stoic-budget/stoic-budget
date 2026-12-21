import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  type FindOptionsWhere,
  In,
  IsNull,
  type QueryDeepPartialEntity,
  type Repository,
} from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import { StatementStatus } from '../../../entities/statement.entity';
import {
  type Transaction,
  TransactionCategorySource,
  type TransferPairSource,
} from '../../../entities/transaction.entity';

/**
 * Which rows pairing may use, for a query joining the row's statement as `s`:
 * rows without a statement, and rows of a statement that is not in the trash
 * and has been read. The same rows the income and spending figures count
 * (`onlyFlows`): a statement held for review counts there, so it pairs here,
 * or a transfer to it would count twice. A statement still being parsed has
 * not stored its account yet (it does so with its final status), so two of one
 * account's statements would look like two accounts; a failed one has no rows
 * that are real.
 */
export const PAIRABLE_STATEMENT = {
  where:
    '(t.statementId IS NULL OR (s.deletedAt IS NULL AND s.status NOT IN (:...unreadStatuses)))',
  params: { unreadStatuses: [StatementStatus.PROCESSING, StatementStatus.ERROR] },
};

/**
 * Writes the pairs. Each one only lands if both legs are still unpaired, so
 * two overlapping runs (an import and a manual detect) cannot cross-link rows.
 *
 * A leg that was only suggested "Transfers to people" (or any other kind)
 * loses the suggestion: money between the owner's own accounts is not a
 * payment to someone, and the import could not know that before pairing.
 */
export async function writeTransferPairs(
  transactions: Repository<Transaction>,
  pairs: Array<{ outgoing: { id: string }; incoming: { id: string } }>,
  source: TransferPairSource,
): Promise<number> {
  let applied = 0;
  for (const pair of pairs) {
    const legs = [pair.outgoing.id, pair.incoming.id];
    const paired = await pairBothLegs(
      transactions,
      { id: In(legs), transferPairId: IsNull() },
      { transferPairId: randomUUID(), transferPairSource: source },
    );
    if (!paired) {
      continue;
    }
    applied += 1;
    await transactions.update(
      { id: In(legs), categorySource: TransactionCategorySource.KIND, isVerified: false },
      {
        categoryId: null,
        categorySource: TransactionCategorySource.DEFAULT,
        categoryReason: null,
      },
    );
  }
  return applied;
}

/** A leg was paired meanwhile: rolls the pairing back. */
class HalfPair extends Error {}

/**
 * Pairs two legs in one go, or not at all. A leg paired meanwhile (two runs
 * overlapping, a link racing a sync) rolls the whole write back, and with it
 * what the database did on the way: joining a pair clears a crypto row's
 * "count as income or spending" tick, which undoing a half pair with a second
 * update would leave lost.
 */
export async function pairBothLegs(
  transactions: Repository<Transaction>,
  where: FindOptionsWhere<Transaction>,
  values: QueryDeepPartialEntity<Transaction>,
): Promise<boolean> {
  try {
    await transactions.manager.transaction(async manager => {
      const repository = manager.getRepository(transactions.target);
      // A leg of a transfer is no longer money moved off to an untracked account.
      await repository.update(
        { ...where, movedToOwnAccount: true },
        { movedToOwnAccount: false, ownAccountName: null, excludedFromBudgets: false },
      );
      const result = await repository.update(where, values);
      if (result.affected !== 2) {
        throw new HalfPair();
      }
    });
    return true;
  } catch (error) {
    if (error instanceof HalfPair) {
      return false;
    }
    throw error;
  }
}

/**
 * Refuses a row that cannot be a leg of a transfer or a reimbursement: a
 * suspected duplicate, a row the bank still holds as pending (it may never
 * book, and its booked version replaces it), part of a split, already paired,
 * or interest split off a loan payment (spending on the loan account, never a leg).
 */
export function assertFreeLeg(leg: Transaction): void {
  if (leg.isDuplicate) {
    throw new BadRequestException(appError('TRANSACTION_LEG_DUPLICATE', { id: leg.id }));
  }
  if (leg.isPending) {
    throw new BadRequestException(appError('TRANSACTION_LEG_PENDING', { id: leg.id }));
  }
  if (leg.splitGroupId) {
    throw new BadRequestException(appError('TRANSACTION_LEG_SPLIT', { id: leg.id }));
  }
  if (leg.loanInterestOfId) {
    throw new BadRequestException(appError('LOAN_INTEREST_STAYS_ON_LOAN'));
  }
  if (leg.transferFeeOfId) {
    throw new BadRequestException(appError('TRANSFER_FEE_NOT_APPLICABLE'));
  }
  if (leg.transferPairId) {
    throw new ConflictException(appError('TRANSACTION_LEG_TRANSFERRED', { id: leg.id }));
  }
}
