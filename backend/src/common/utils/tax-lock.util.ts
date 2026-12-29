import { ConflictException, HttpException } from '@nestjs/common';
import type { FindOptionsWhere, Repository } from 'typeorm';
import type { Transaction } from '../../entities/transaction.entity';
import { appError } from '../errors/app-error';

export const TAX_LOCKED_ERROR_CODE = 'TAX_LOCKED' as const;

/**
 * Refuses to delete rows that are part of a filed tax return.
 *
 * A filed return was built from these rows and submitted to a tax authority.
 * Deleting one leaves the books disagreeing with what was filed, and the
 * deletion would be invisible in the return itself. The return has to be
 * reopened first — a deliberate, audited step.
 */
export async function assertNoTaxLockedTransactions(
  repository: Repository<Transaction>,
  where: FindOptionsWhere<Transaction>,
): Promise<void> {
  const locked = await repository.count({ where: { ...where, taxLocked: true } });
  if (locked > 0) {
    throw taxLockedConflict(locked);
  }
}

/**
 * Refuses to change a category's type while a filed return holds its rows:
 * the type puts them on the sale or purchase side of the return (vatSideOf),
 * so the filed boxes would move. A private row counts by the category it had.
 */
export async function assertCategoryTypeChangeable(
  repository: Repository<Transaction>,
  workspaceId: string,
  categoryId: string,
): Promise<void> {
  await assertNoTaxLockedTransactions(repository, { workspaceId, categoryId });
  await assertNoTaxLockedTransactions(repository, { workspaceId, privateCategoryId: categoryId });
}

/**
 * The same for rows about to be deleted or taken out of the counts (a
 * statement read again, trashed or deleted, a row deleted): besides a locked
 * row of their own, a row whose loan interest (loans/loan-interest-row) is
 * locked refuses too, since the interest counts and goes with its payment.
 */
export async function assertRowsRemovable(
  repository: Repository<Transaction>,
  where: FindOptionsWhere<Transaction>,
): Promise<void> {
  const own = await repository.count({ where: { ...where, taxLocked: true } });
  const carrying = await repository
    .createQueryBuilder('payment')
    .setFindOptions({ where })
    .innerJoin(
      'transactions',
      'interest',
      'interest.loan_interest_of_id = payment.id AND interest.workspace_id = payment.workspace_id AND interest.tax_locked',
    )
    .getCount();
  if (own + carrying > 0) {
    throw taxLockedConflict(own + carrying);
  }
}

/** The refusal itself, for callers that already hold the rows. */
export function taxLockedConflict(locked: number): ConflictException {
  return new ConflictException(appError(TAX_LOCKED_ERROR_CODE, { count: locked }));
}

/**
 * A row edit refused for a filed return names the frozen fields (`categoryId`) to the
 * reader. Where the caller asked for one plain change, it says so plainly instead.
 */
export function plainTaxLock(error: unknown): never {
  const body = error instanceof HttpException ? error.getResponse() : null;
  const code = body && typeof body === 'object' && 'code' in body ? body.code : null;
  throw code === 'TRANSACTION_TAX_LOCKED_FIELDS' ? taxLockedConflict(1) : error;
}

/**
 * Refuses to remove rows (into the trash, which a purge empties later, or for
 * good) while a repayment linked to one of them is on a filed return: removing
 * its expense moves the repayment back to its own category (repayments-on-delete),
 * which the return forbids. Refused when the person acts, not at the purge, so
 * the trash never holds a document that cannot go (#1849). Run after
 * `assertRowsRemovable`, which already refuses a locked repayment among the rows.
 */
export async function assertRepaymentsUnlocked(
  repository: Repository<Transaction>,
  where: FindOptionsWhere<Transaction>,
): Promise<void> {
  const rows = await repository.find({ where, select: { id: true, workspaceId: true } });
  if (rows.length === 0) {
    return;
  }
  const [{ locked }] = await repository.query(
    `SELECT count(*)::int AS locked FROM transactions repayment
      WHERE repayment.tax_locked
        AND (repayment.workspace_id, repayment.reimbursement_of_id) IN (
          SELECT * FROM unnest($1::uuid[], $2::uuid[]))`,
    [rows.map(row => row.workspaceId), rows.map(row => row.id)],
  );
  if (locked > 0) {
    throw taxLockedConflict(locked);
  }
}
