import type { EntityManager } from 'typeorm';
import { ReceiptStatus } from '../../../entities/receipt.entity';
import { mirrorLegsOf } from './transfer-mirrors';

/** A receipt a delete sent back to Review, as approved: undoing the delete re-attaches it. */
export interface SentBackReceipt {
  id: string;
  transactionId: string;
  createdTransaction: boolean | null;
}

type SplitPart = { id: string; splitGroupId: string | null; splitIndex: number | null };

/**
 * A receipt on a split part that is deleted while other parts of its split stay
 * moves to the first part left, as the part's copies and fingerprint do
 * (`handOverSplitIdentity`): the expense is still in the books, so Review must not
 * offer to book it again. `leave` is a receipt going to the trash with the rows.
 */
export async function keepReceiptsOnSplit(
  manager: EntityManager,
  workspaceId: string,
  ids: string[],
  closure: SplitPart[],
  leave?: string,
): Promise<void> {
  for (const part of closure) {
    if (!ids.includes(part.id) || !part.splitGroupId) continue;
    const [heir] = closure
      .filter(other => other.splitGroupId === part.splitGroupId && !ids.includes(other.id))
      .sort((a, b) => (a.splitIndex ?? Infinity) - (b.splitIndex ?? Infinity));
    if (!heir) continue;
    await manager.query(
      `UPDATE receipts SET transaction_id = $3
        WHERE workspace_id = $1 AND transaction_id = $2 AND ($4::uuid IS NULL OR id <> $4)`,
      [workspaceId, part.id, heir.id, leave ?? null],
    );
  }
}

/**
 * Receipts approved onto rows about to be deleted go back to Review: unlinked,
 * as the foreign key would leave them, and without the stored match to those
 * rows, but no longer "Approved" with nothing behind it, a receipt with no way to
 * book or attach it again (#1800). A receipt still waiting in Review loses a
 * stored match naming one of the rows too: its Approve would aim at a row that is
 * gone. `leave` is a receipt going to the trash with the rows: its restore needs it
 * as it was. Answers the receipts sent back, as they were approved.
 */
export async function sendReceiptsBackToReview(
  manager: EntityManager,
  workspaceId: string,
  ids: string[],
  leave?: string,
): Promise<SentBackReceipt[]> {
  if (ids.length === 0) return [];
  const [sent] = (await manager.query(
    `WITH sent AS (
       SELECT id, transaction_id, created_transaction FROM receipts
        WHERE workspace_id = $1 AND transaction_id = ANY($2::uuid[]) AND status = $3
          AND ($5::uuid IS NULL OR id <> $5)
        ORDER BY id FOR UPDATE)
     UPDATE receipts r
        SET status = $4, transaction_id = NULL, created_transaction = NULL,
            metadata = r.metadata - 'transactionMatch'
       FROM sent WHERE r.id = sent.id
     RETURNING sent.id, sent.transaction_id, sent.created_transaction`,
    [workspaceId, ids, ReceiptStatus.APPROVED, ReceiptStatus.REVIEWED, leave ?? null],
  )) as [Array<{ id: string; transaction_id: string; created_transaction: boolean | null }>];
  await manager.query(
    `UPDATE receipts SET metadata = metadata - 'transactionMatch'
      WHERE workspace_id = $1 AND status <> $3 AND transaction_id IS NULL
        AND metadata -> 'transactionMatch' -> 'transactionIds' ?| $2::text[]`,
    [workspaceId, ids, ReceiptStatus.APPROVED],
  );
  return sent.map(row => ({
    id: row.id,
    transactionId: row.transaction_id,
    createdTransaction: row.created_transaction,
  }));
}

/**
 * `sendReceiptsBackToReview` for rows deleted straight away rather than through
 * the transaction delete (an import undone, a pending row the bank dropped, a
 * statement read or converted again, a created row undone): their mirror legs go
 * too, by the database's trigger, so their receipts go back as well (#1884).
 * Call it before the delete: the foreign key unlinks the receipts.
 */
export async function sendBackBeforeDirectDelete(
  manager: EntityManager,
  workspaceId: string,
  ids: readonly string[],
): Promise<void> {
  if (ids.length === 0) return;
  const mirrors = await mirrorLegsOf(manager, workspaceId, ids);
  await sendReceiptsBackToReview(manager, workspaceId, [...ids, ...mirrors]);
}

/**
 * Undo of a delete, after the rows are back (the row and its mirror legs): the
 * receipts the delete sent back to Review are approved onto them again, as they
 * were. Only one still unlinked and in Review: a receipt booked or attached
 * meanwhile stays where it went. The approve locks the receipt and leaves a
 * linked one alone, so the two cannot both win.
 */
export async function reattachReceipts(
  manager: EntityManager,
  workspaceId: string,
  receipts: readonly SentBackReceipt[],
): Promise<void> {
  for (const receipt of receipts) {
    await manager.query(
      `UPDATE receipts SET status = $4, transaction_id = $3, created_transaction = $5
        WHERE workspace_id = $1 AND id = $2 AND status = $6 AND transaction_id IS NULL
          AND EXISTS (SELECT 1 FROM transactions t WHERE t.workspace_id = $1 AND t.id = $3)`,
      [
        workspaceId,
        receipt.id,
        receipt.transactionId,
        ReceiptStatus.APPROVED,
        receipt.createdTransaction,
        ReceiptStatus.REVIEWED,
      ],
    );
  }
}
