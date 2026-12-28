import { NotFoundException } from '@nestjs/common';
import { type EntityManager, In, Not } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import {
  flowAmountSql,
  flowsSql,
  refundSql,
} from '../../../common/utils/counted-transactions.util';
import { touchesHiddenRows } from '../../../common/utils/private-row-writes.util';
import { readablePrivateSql } from '../../../common/utils/transaction-privacy.util';
import type { TransactionDeletePreview } from '../../../contracts';
import { Transaction } from '../../../entities/transaction.entity';
import { categoryPutBackOnUnlink } from '../services/reimbursement-category';
import { withLoanPaymentLegs } from './loan-payment-legs';
import { mirrorLegsOf } from './transfer-mirrors';

/**
 * The rows a delete of these takes: themselves, the other leg of a loan
 * payment, and the mirror leg "transfer to account" booked (it comes back with
 * the row on undo). The delete and its preview both ask here, so they agree.
 */
export async function rowsDeletedTogether(
  manager: EntityManager,
  workspaceId: string,
  ids: readonly string[],
): Promise<string[]> {
  const withLegs = await withLoanPaymentLegs(manager, workspaceId, [...new Set(ids)]);
  return [...withLegs, ...(await mirrorLegsOf(manager, workspaceId, withLegs))];
}

type Leg = TransactionDeletePreview['released'][number];

interface LegRow {
  id: string;
  amount: string;
  currency: string;
  transaction_type: 'income' | 'expense';
  account: string | null;
  is_verified: boolean;
  counts: boolean;
  refund: boolean;
}

/** The columns the counting rule (`flowsSql`, `refundSql`, `flowAmountSql`) reads. */
const COUNTED_COLUMNS = [
  'id',
  'workspace_id',
  'currency',
  'transaction_type',
  'debit',
  'credit',
  'amount',
  'wallet_id',
  'branch_id',
  'crypto_wallet_id',
  'counts_as_flow',
  'is_verified',
  'is_duplicate',
  'is_pending',
  'statement_id',
  'loan_interest_of_id',
  'transfer_fee_of_id',
  'excluded_from_budgets',
  'category_id',
  'transfer_pair_id',
  'transfer_pair_kind',
  'reimbursement_of_id',
];

/** `source`'s row as the counting rule reads it, some columns as they will be. */
function rowAs(source: string, will: Record<string, string>): string {
  return COUNTED_COLUMNS.map(column =>
    column in will ? `${will[column]} AS ${column}` : `${source}.${column}`,
  ).join(', ');
}

/** The answer's fields of a row aliased `alias`, its account, and whether it counts (`counts`). */
function legSql(alias: string, counts = flowsSql(alias)): string {
  return `SELECT ${alias}.id, ${alias}.currency, ${alias}.transaction_type, ${alias}.is_verified,
            ${flowAmountSql(alias)}::text AS amount,
            COALESCE(w.name, b.name, cw.label, cw.address) AS account,
            ${counts} AS counts, ${refundSql(alias)} AS refund`;
}

function accountJoins(alias: string): string {
  return `LEFT JOIN wallets w ON w.id = ${alias}.wallet_id AND w.workspace_id = ${alias}.workspace_id
          LEFT JOIN branches b ON b.id = ${alias}.branch_id AND b.workspace_id = ${alias}.workspace_id
          LEFT JOIN crypto_wallets cw
            ON cw.id = ${alias}.crypto_wallet_id AND cw.workspace_id = ${alias}.workspace_id`;
}

const NOTHING = {
  released: [],
  deletedWith: [],
  feesDeleted: [],
  repaymentsCounting: [],
  repaymentsReleased: [],
};

/**
 * What deleting the row does to the rows around it, before it is deleted:
 * each other leg of its pair goes with it or is released, the fee booked
 * beside the pair goes, and partial repayments of a released leg, left out
 * while it was a transfer leg, count from then on, as do partial repayments of
 * a row the delete takes (its link cleared). A released leg is counted
 * as it will be: no pair, no link to a row the delete takes (the database
 * clears it), and a repayment of a deleted expense under the category the
 * delete puts it back to (#1808). Another member's private row (the row or its other leg) is not
 * this person's to delete, as the delete refuses it: only that is said; their
 * private repayment is not named.
 * No merchant: the question needs only the money and the account.
 */
export async function deletePreview(
  manager: EntityManager,
  workspaceId: string,
  id: string,
  viewerMemberId: string | null,
): Promise<TransactionDeletePreview> {
  const found: unknown[] = await manager.query(
    'SELECT 1 FROM transactions WHERE workspace_id = $1 AND id = $2',
    [workspaceId, id],
  );
  if (found.length === 0) throw new NotFoundException(appError('TRANSACTION_NOT_FOUND'));
  if (await touchesHiddenRows(manager, workspaceId, [id], viewerMemberId, { transferLegs: true })) {
    return { writable: false, ...NOTHING };
  }

  const gone = await rowsDeletedTogether(manager, workspaceId, [id]);
  const putBack = await categoriesPutBack(manager, workspaceId, gone);
  const legs: LegRow[] = await manager.query(
    `${legSql('l')}
       FROM (SELECT ${rowAs('leg', {
         transfer_pair_id: 'NULL::uuid',
         reimbursement_of_id:
           'CASE WHEN leg.reimbursement_of_id = ANY($3::uuid[]) THEN NULL ELSE leg.reimbursement_of_id END',
         category_id:
           'CASE WHEN leg.id = ANY($4::uuid[]) THEN ($5::uuid[])[array_position($4::uuid[], leg.id)] ELSE leg.category_id END',
       })}
               FROM transactions t
               JOIN transactions leg
                 ON leg.workspace_id = t.workspace_id
                AND leg.transfer_pair_id = t.transfer_pair_id AND leg.id <> t.id
              WHERE t.workspace_id = $1 AND t.id = $2) l
       ${accountJoins('l')}
      ORDER BY l.id`,
    [workspaceId, id, gone, putBack.ids, putBack.categories],
  );
  if (legs.length === 0) return { writable: true, ...NOTHING };

  const released = legs.filter(row => !gone.includes(row.id));
  const [fees, repayments, repaymentsOfGone] = await Promise.all([
    feesOfPair(manager, workspaceId, id),
    repaymentsCounting(
      manager,
      workspaceId,
      released.filter(row => row.counts).map(row => row.id),
      gone,
      viewerMemberId,
    ),
    repaymentsReleased(
      manager,
      workspaceId,
      gone,
      legs.map(row => row.id),
      putBack,
      viewerMemberId,
    ),
  ]);
  return {
    writable: true,
    released: released.map(row => leg(row, true)),
    deletedWith: legs.filter(row => gone.includes(row.id)).map(row => leg(row, false)),
    feesDeleted: fees.map(row => leg(row, false)),
    repaymentsCounting: repayments.map(row => leg(row, true)),
    repaymentsReleased: repaymentsOfGone.map(row => leg(row, true)),
  };
}

/**
 * The repayments of the rows the delete takes, as `putBackRepaymentsOf` finds
 * them, with the category the delete puts each back to; one it leaves is not listed.
 */
async function categoriesPutBack(
  manager: EntityManager,
  workspaceId: string,
  gone: string[],
): Promise<{ ids: string[]; categories: Array<string | null> }> {
  const repayments = await manager.getRepository(Transaction).find({
    where: { workspaceId, reimbursementOfId: In(gone), id: Not(In(gone)) },
    order: { id: 'ASC' },
  });
  const ids: string[] = [];
  const categories: Array<string | null> = [];
  for (const repayment of repayments) {
    const back = await categoryPutBackOnUnlink(manager, repayment);
    if (back) {
      ids.push(repayment.id);
      categories.push(back.categoryId);
    }
  }
  return { ids, categories };
}

/** The fee booked beside the row's transfer: the delete drops it with the pair. */
function feesOfPair(manager: EntityManager, workspaceId: string, id: string): Promise<LegRow[]> {
  return manager.query(
    `${legSql('fee')}
       FROM transactions fee
       ${accountJoins('fee')}
      WHERE fee.workspace_id = $1
        AND fee.transfer_fee_of_id IN (
          SELECT leg.id FROM transactions t
            JOIN transactions leg
              ON leg.workspace_id = t.workspace_id AND leg.transfer_pair_id = t.transfer_pair_id
           WHERE t.workspace_id = $1 AND t.id = $2)
      ORDER BY fee.id`,
    [workspaceId, id],
  );
}

/**
 * Partial repayments of these released legs that count in no total now (their
 * expense is a transfer leg) and will once it is not: counted as they will be,
 * their own checks only, the expense being one that counts.
 */
function repaymentsCounting(
  manager: EntityManager,
  workspaceId: string,
  countingLegs: string[],
  gone: string[],
  viewerMemberId: string | null,
): Promise<LegRow[]> {
  if (countingLegs.length === 0) return Promise.resolve([]);
  return manager.query(
    // Each counts from then on, as a refund: it pays back an expense.
    `${legSql('r', 'true')}
       FROM transactions r
       JOIN (SELECT ${rowAs('own', { reimbursement_of_id: 'NULL::uuid' })}
               FROM transactions own WHERE own.workspace_id = $1) own_checks
         ON own_checks.id = r.id
       ${accountJoins('r')}
      WHERE r.workspace_id = $1 AND r.reimbursement_of_id = ANY($2::uuid[])
        AND NOT (r.id = ANY($3::uuid[]))
        AND NOT ${flowsSql('r')} AND ${flowsSql('own_checks')}
        AND ${readablePrivateSql('r', '$4')}
      ORDER BY r.id`,
    [workspaceId, countingLegs, gone, viewerMemberId],
  );
}

/**
 * Partial repayments of the rows the delete takes (a full one is a pair leg,
 * named in `released`): the database clears their link and the delete puts
 * back the category the link set, so each is counted as it will be, as income
 * or a refund, when that differs from how it counts now (its expense is a
 * transfer leg, so it counts nowhere).
 */
function repaymentsReleased(
  manager: EntityManager,
  workspaceId: string,
  gone: string[],
  legIds: string[],
  putBack: { ids: string[]; categories: Array<string | null> },
  viewerMemberId: string | null,
): Promise<LegRow[]> {
  return manager.query(
    `${legSql('r')}
       FROM (SELECT ${rowAs('own', {
         reimbursement_of_id: 'NULL::uuid',
         category_id:
           'CASE WHEN own.id = ANY($4::uuid[]) THEN ($5::uuid[])[array_position($4::uuid[], own.id)] ELSE own.category_id END',
       })}, own.is_private, own.owner_member_id
               FROM transactions own
              WHERE own.workspace_id = $1 AND own.reimbursement_of_id = ANY($2::uuid[])
                AND NOT (own.id = ANY($2::uuid[])) AND NOT (own.id = ANY($3::uuid[]))) r
       JOIN transactions now ON now.workspace_id = r.workspace_id AND now.id = r.id
       ${accountJoins('r')}
      WHERE ${flowsSql('r')} AND ${readablePrivateSql('r', '$6')}
        AND NOT (${flowsSql('now')} AND ${refundSql('now')} = ${refundSql('r')})
      ORDER BY r.id`,
    [workspaceId, gone, legIds, putBack.ids, putBack.categories, viewerMemberId],
  );
}

/** A row as the answer says it: where it counts only when it stays. */
function leg(row: LegRow, stays: boolean): Leg {
  return {
    id: row.id,
    amount: row.amount,
    currency: row.currency,
    side: row.transaction_type === 'income' ? 'in' : 'out',
    account: row.account,
    countsAs: stays && row.counts ? countsAs(row) : null,
    inReview: stays && !row.is_verified,
  };
}

function countsAs(row: LegRow): 'income' | 'spending' | 'refund' {
  if (row.transaction_type === 'expense') return 'spending';
  return row.refund ? 'refund' : 'income';
}
