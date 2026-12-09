import type { EntityManager } from 'typeorm';

/**
 * Which of these rows a receipt documents: one attached to the row, or one whose scan created the
 * row's statement. The same link `transactionTagPairsSql` follows for a receipt's tags; a receipt in
 * the trash documents nothing.
 */
export async function documentedByReceipt(
  manager: EntityManager,
  workspaceId: string,
  transactionIds: readonly string[],
): Promise<Set<string>> {
  if (transactionIds.length === 0) return new Set();
  const found: Array<{ id: string }> = await manager.query(
    `SELECT DISTINCT tx.id
       FROM transactions tx
       JOIN receipts r ON r.workspace_id = tx.workspace_id AND r.deleted_at IS NULL
        AND (r.transaction_id = tx.id OR (tx.statement_id IS NOT NULL AND r.statement_id = tx.statement_id))
      WHERE tx.workspace_id = $1 AND tx.id = ANY($2)`,
    [workspaceId, [...transactionIds]],
  );
  return new Set(found.map(row => row.id));
}
