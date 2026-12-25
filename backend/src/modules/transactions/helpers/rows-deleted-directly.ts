import type { EntityManager } from 'typeorm';
import { sendReceiptsBackToReview } from './receipts-on-deleted-rows';
import { mirrorLegsOf } from './transfer-mirrors';

/**
 * The rows that go when `ids` are deleted: the rows themselves, their mirror
 * legs (the database's trigger deletes those), and the loan interest and
 * transfer fees booked off any of them (their foreign keys cascade).
 */
async function goingWith(
  manager: EntityManager,
  workspaceId: string,
  ids: readonly string[],
): Promise<string[]> {
  const legs = [...ids, ...(await mirrorLegsOf(manager, workspaceId, ids))];
  const offshoots: Array<{ id: string }> = await manager.query(
    `SELECT id FROM transactions
      WHERE workspace_id = $1
        AND (loan_interest_of_id = ANY($2::uuid[]) OR transfer_fee_of_id = ANY($2::uuid[]))`,
    [workspaceId, legs],
  );
  return [...new Set([...legs, ...offshoots.map(row => row.id)])];
}

/**
 * Locks what a direct delete of `ids` touches: first the receipts approved onto
 * those rows or naming them in a stored match, then the rows, each in id order.
 * An approve locks its receipt and then its row, so the two take their locks in
 * the same order and never wait on each other in a circle; and an approve that
 * commits first is seen by the send-back, never left "Approved" on a row gone.
 */
export async function lockForDirectDelete(
  manager: EntityManager,
  workspaceId: string,
  ids: readonly string[],
): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await goingWith(manager, workspaceId, ids);
  await manager.query(
    `SELECT id FROM receipts
      WHERE workspace_id = $1
        AND (transaction_id = ANY($2::uuid[])
             OR metadata -> 'transactionMatch' -> 'transactionIds' ?| $2::text[])
      ORDER BY id FOR UPDATE`,
    [workspaceId, rows],
  );
  await manager.query(
    `SELECT id FROM transactions WHERE workspace_id = $1 AND id = ANY($2::uuid[])
      ORDER BY id FOR UPDATE`,
    [workspaceId, rows],
  );
  return rows;
}

/**
 * `sendReceiptsBackToReview` for rows deleted straight away rather than through
 * the transaction delete (an import undone, a pending row the bank dropped, a
 * statement read or converted again, a held loan payment, a crypto wallet
 * removed, a created row undone), and for what goes with them (`goingWith`), so
 * no receipt stays "Approved" on a row that is gone (#1884). Call it in the
 * delete's transaction, before the delete: the foreign key unlinks the receipts.
 */
export async function sendBackBeforeDirectDelete(
  manager: EntityManager,
  workspaceId: string,
  ids: readonly string[],
): Promise<void> {
  const rows = await lockForDirectDelete(manager, workspaceId, ids);
  if (rows.length > 0) await sendReceiptsBackToReview(manager, workspaceId, rows);
}
