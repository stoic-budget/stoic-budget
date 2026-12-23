import { NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { appError } from '../../../common/errors/app-error';
import {
  flowAmountSql,
  flowsSql,
  refundSql,
} from '../../../common/utils/counted-transactions.util';
import type { TransactionDeletePreview } from '../../../contracts';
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

interface LegRow {
  id: string;
  amount: string;
  currency: string;
  transaction_type: 'income' | 'expense';
  account: string | null;
  counts: boolean;
  refund: boolean;
}

/**
 * What deleting the row does to the other legs of its pair, before it is
 * deleted: each leg either goes with it or is released, and a released leg
 * counts as income or spending from then on (or nowhere, while it does not count).
 * No merchant: the question needs only the money and the account.
 */
export async function deletePreview(
  manager: EntityManager,
  workspaceId: string,
  id: string,
): Promise<TransactionDeletePreview> {
  const found: unknown[] = await manager.query(
    'SELECT 1 FROM transactions WHERE workspace_id = $1 AND id = $2',
    [workspaceId, id],
  );
  if (found.length === 0) throw new NotFoundException(appError('TRANSACTION_NOT_FOUND'));

  const legs: LegRow[] = await manager.query(
    `SELECT leg.id, leg.currency, leg.transaction_type,
            ${flowAmountSql('leg')}::text AS amount,
            COALESCE(w.name, b.name) AS account,
            ${flowsSql('leg')} AS counts, ${refundSql('leg')} AS refund
       FROM transactions t
       JOIN transactions leg
         ON leg.workspace_id = t.workspace_id
        AND leg.transfer_pair_id = t.transfer_pair_id AND leg.id <> t.id
       LEFT JOIN wallets w ON w.id = leg.wallet_id AND w.workspace_id = leg.workspace_id
       LEFT JOIN branches b ON b.id = leg.branch_id AND b.workspace_id = leg.workspace_id
      WHERE t.workspace_id = $1 AND t.id = $2
      ORDER BY leg.id`,
    [workspaceId, id],
  );
  if (legs.length === 0) return { released: [], deletedWith: [] };

  const together = new Set(await rowsDeletedTogether(manager, workspaceId, [id]));
  const leg = (row: LegRow, released: boolean) => ({
    id: row.id,
    amount: row.amount,
    currency: row.currency,
    side: row.transaction_type === 'income' ? ('in' as const) : ('out' as const),
    account: row.account,
    countsAs: !(released && row.counts) ? null : countsAs(row),
  });
  return {
    released: legs.filter(row => !together.has(row.id)).map(row => leg(row, true)),
    deletedWith: legs.filter(row => together.has(row.id)).map(row => leg(row, false)),
  };
}

function countsAs(row: LegRow): 'income' | 'spending' | 'refund' {
  if (row.transaction_type === 'expense') return 'spending';
  return row.refund ? 'refund' : 'income';
}
