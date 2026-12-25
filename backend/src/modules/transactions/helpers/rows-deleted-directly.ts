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
 * The fees booked beside the transfer pairs `rows` belong to, the partner leg's
 * included: a delete that releases a pair drops them (`dropTransferFees`), which
 * sends their receipts back itself. Locked here up front, so that too takes its
 * locks in the order below.
 */
async function pairFees(
  manager: EntityManager,
  workspaceId: string,
  rows: readonly string[],
): Promise<string[]> {
  const fees: Array<{ id: string }> = await manager.query(
    `SELECT fee.id FROM transactions fee
       JOIN transactions leg ON leg.workspace_id = fee.workspace_id AND leg.id = fee.transfer_fee_of_id
       JOIN transactions gone ON gone.workspace_id = leg.workspace_id
                             AND gone.transfer_pair_id = leg.transfer_pair_id
      WHERE fee.workspace_id = $1 AND gone.id = ANY($2::uuid[])`,
    [workspaceId, rows],
  );
  return fees.map(fee => fee.id);
}

/**
 * Locks the receipts a delete of `ids` may change, in id order: those approved
 * onto the rows that go with them (`goingWith`) or onto the fees of their
 * transfer pairs (`pairFees`), or naming any of those rows in a stored match.
 * An approve locks its receipt before its row, so a delete that takes these
 * locks before any row lock never waits on an approve in a circle, and an
 * approve that commits first is seen by the send-back. Answers the rows that go
 * with `ids` and the rows whose receipts were locked.
 */
export async function lockReceiptsForDelete(
  manager: EntityManager,
  workspaceId: string,
  ids: readonly string[],
): Promise<{ rows: string[]; locked: string[] }> {
  if (ids.length === 0) return { rows: [], locked: [] };
  const rows = await goingWith(manager, workspaceId, ids);
  const locked = [...new Set([...rows, ...(await pairFees(manager, workspaceId, rows))])];
  await manager.query(
    `SELECT id FROM receipts
      WHERE workspace_id = $1
        AND (transaction_id = ANY($2::uuid[])
             OR metadata -> 'transactionMatch' -> 'transactionIds' ?| $2::text[])
      ORDER BY id FOR UPDATE`,
    [workspaceId, locked],
  );
  return { rows, locked };
}

/**
 * Locks what a direct delete of `ids` touches: first the receipts
 * (`lockReceiptsForDelete`), then the rows, in id order. A row an approve is
 * attaching to is waited for, so its receipt is seen approved. Answers the rows
 * that go with `ids` (`goingWith`).
 */
export async function lockForDirectDelete(
  manager: EntityManager,
  workspaceId: string,
  ids: readonly string[],
): Promise<string[]> {
  const { rows, locked } = await lockReceiptsForDelete(manager, workspaceId, ids);
  await lockRows(manager, workspaceId, locked);
  return rows;
}

/**
 * Locks these rows in id order. After the receipts (`lockReceiptsForDelete`): an
 * approve attaching to one of them is waited for, so the send-back sees it.
 */
export async function lockRows(
  manager: EntityManager,
  workspaceId: string,
  ids: readonly string[],
): Promise<void> {
  if (ids.length === 0) return;
  await manager.query(
    `SELECT id FROM transactions WHERE workspace_id = $1 AND id = ANY($2::uuid[])
      ORDER BY id FOR UPDATE`,
    [workspaceId, ids],
  );
}

/**
 * `sendReceiptsBackToReview` for rows deleted straight away rather than through
 * the transaction delete (an import undone, a pending row the bank dropped, a
 * statement read or converted again or deleted for good, a held loan payment,
 * a crypto wallet removed, a created row undone, a mirror leg unlinked, loan
 * interest joined back), and for what goes with them (`goingWith`), so
 * no receipt stays "Approved" on a row that is gone (#1884). Call it in the
 * delete's transaction, before the delete: the foreign key unlinks the receipts.
 * Answers the rows that go: delete them with `deletePromotingCopies`, or a scan's
 * row flagged as a copy of one stays a duplicate of nothing, counted nowhere.
 */
export async function sendBackBeforeDirectDelete(
  manager: EntityManager,
  workspaceId: string,
  ids: readonly string[],
): Promise<string[]> {
  const rows = await lockForDirectDelete(manager, workspaceId, ids);
  if (rows.length > 0) await sendReceiptsBackToReview(manager, workspaceId, rows);
  return rows;
}
