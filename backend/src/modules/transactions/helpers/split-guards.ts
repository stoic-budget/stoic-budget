import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { EntityManager, Repository } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import { settlesBillSql } from '../../../common/utils/counted-transactions.util';
import { currencyCodeOrDefault, currencyOrOwn } from '../../../common/utils/currency.util';
import { assertAmountsWithinLimit } from '../../../common/utils/currency-amount-fit.util';
import { roundToCurrency } from '../../../common/utils/money.util';
import { canReadPrivate } from '../../../common/utils/transaction-privacy.util';
import type { SplitTransactionBody } from '../../../contracts';
import { minorUnitsOf } from '../../../contracts/common/currency-minor-units';
import { checkSplit } from '../../../contracts/money/split';
import { Transaction } from '../../../entities/transaction.entity';
import { Workspace } from '../../../entities/workspace.entity';
import type { WorkspaceMember } from '../../../entities/workspace-member.entity';
import { assertSplitAllowed } from './pair-guards';

/** The member id of the user splitting rows in this workspace, or null without one. */
export async function memberIdOf(
  members: Repository<WorkspaceMember>,
  workspaceId: string,
  userId: string,
): Promise<string | null> {
  const member = await members.findOne({ where: { workspaceId, userId }, select: { id: true } });
  return member?.id ?? null;
}

/**
 * A private row is its owner's to split or put back together. Anyone else
 * would fold a row they cannot read into one they can, or the other way round.
 */
export function assertMayReshape(
  rows: ReadonlyArray<Pick<Transaction, 'isPrivate' | 'ownerMemberId'>>,
  viewerMemberId: string | null,
): void {
  if (rows.some(row => !canReadPrivate(row, viewerMemberId))) {
    throw new ForbiddenException(appError('TRANSACTION_SPLIT_PRIVATE_NOT_OWNER'));
  }
}

/** The currency a row's amounts are in: its own, else the workspace's. */
export async function rowCurrency(
  manager: EntityManager,
  row: Pick<Transaction, 'currency' | 'workspaceId'>,
): Promise<string> {
  const own = currencyOrOwn(row.currency, '');
  if (own) {
    return own;
  }
  const workspace = await manager
    .getRepository(Workspace)
    .findOne({ where: { id: row.workspaceId ?? '' }, select: { currency: true } });
  return currencyCodeOrDefault(workspace?.currency);
}

/** `assertSplittable` in the row's currency, which comes back with the total. */
export async function checkSplittable(
  manager: EntityManager,
  row: Transaction,
  dto: SplitTransactionBody,
  viewerMemberId: string | null,
): Promise<{ total: number; currency: string }> {
  const currency = await rowCurrency(manager, row);
  const total = assertSplittable(row, dto, viewerMemberId, currency);
  // Money paid back for it is held against its whole amount (see `assertWithinCost`):
  // the first part alone would be paid back by more than it cost.
  if (
    await manager
      .getRepository(Transaction)
      .exists({ where: { workspaceId: row.workspaceId, reimbursementOfId: row.id } })
  ) {
    throw new BadRequestException(appError('TRANSACTION_SPLIT_LINKED'));
  }
  // A crypto row that pays a bill counts through that link, which stays on the first part alone:
  // the others would drop out of income and spending. Unlink the bill, or split the bill.
  if (row.cryptoWalletId) {
    const [bill] = await manager.query(`SELECT ${settlesBillSql('$1::uuid')} AS "settles"`, [
      row.id,
    ]);
    if (bill?.settles === true) {
      throw new BadRequestException(appError('TRANSACTION_SPLIT_SETTLES_BILL'));
    }
  }
  return { total, currency };
}

/**
 * Guards that a transaction may be split, and returns its authoritative amount.
 *
 * Called twice: once outside the DB transaction as a cheap fast path, and again
 * on the locked row, which is the read the parts are actually derived from.
 */
export function assertSplittable(
  transaction: Transaction,
  dto: SplitTransactionBody,
  viewerMemberId: string | null,
  currency: string = transaction.currency,
): number {
  assertMayReshape([transaction], viewerMemberId);

  // Not split already, and not a balance adjustment (a one-leg pair).
  assertSplitAllowed(transaction);

  // A transfer between own accounts, an investment or a reimbursement is kept
  // out of spending by its link; the parts would not carry it and would count.
  if (
    transaction.transferPairId ||
    transaction.investmentAccountId ||
    transaction.reimbursementOfId
  ) {
    throw new BadRequestException(appError('TRANSACTION_SPLIT_LINKED'));
  }

  // A duplicate-flagged row is excluded from dashboards and reports. Splitting it
  // would produce siblings that default to isDuplicate=false, so the sibling
  // amounts would reappear in those totals. Refuse instead.
  if (transaction.isDuplicate) {
    throw new BadRequestException(appError('TRANSACTION_SPLIT_DUPLICATE'));
  }

  // A pending row counts nowhere, and its parts would default to booked rows
  // that count. Its booked version replaces it in place; split that one.
  if (transaction.isPending) {
    throw new BadRequestException(appError('TRANSACTION_SPLIT_PENDING'));
  }

  // A locked row has already been reported on a filed return. Splitting it
  // re-assesses the tax across the parts, which would change figures that
  // have been submitted to a tax authority.
  if (transaction.taxLocked) {
    throw new BadRequestException(appError('TRANSACTION_SPLIT_TAX_LOCKED'));
  }

  const total = Number(transaction.amount ?? transaction.debit ?? transaction.credit ?? Number.NaN);
  if (!Number.isFinite(total) || total <= 0) {
    throw new BadRequestException(appError('TRANSACTION_SPLIT_NOT_POSITIVE'));
  }

  // A part in the row's own minor units: cents, fils for KWD, whole yen (#1139).
  const finer = dto.parts.find(
    part => roundToCurrency(Number(part.amount), currency) !== Number(part.amount),
  );
  if (finer) {
    throw new BadRequestException({
      ...appError('REQUEST_INVALID'),
      issues: [`parts.amount: ${currency} takes at most ${minorUnitsOf(currency)} decimal places`],
    });
  }
  assertAmountsWithinLimit(
    dto.parts.map(part => part.amount),
    currency,
    'parts.amount',
  );
  const { partsTotal, balanced } = checkSplit(
    total,
    dto.parts.map(part => Number(part.amount)),
    currency,
  );
  if (!balanced) {
    throw new BadRequestException(
      appError('TRANSACTION_SPLIT_SUM_MISMATCH', { total, received: partsTotal }),
    );
  }

  return total;
}
