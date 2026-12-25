import type { EntityManager } from 'typeorm';
import { Transaction } from '../../../entities/transaction.entity';

/**
 * Locks every part of a split group, in id order: the order a delete locks
 * rows in (lockDeleteClosure), so an unsplit and a delete of one of its parts
 * queue instead of deadlocking. The receipts on the parts are locked first, in
 * id order, as a delete takes them (receipts, then rows): unsplit moves them
 * onto the part it keeps, and taking them after the rows would wait on a delete
 * that holds them while it waits on the rows. Hands the parts back by splitIndex.
 * No relations: Postgres cannot lock the nullable side of an outer join.
 */
export async function lockSplitGroup(
  manager: EntityManager,
  workspaceId: string,
  splitGroupId: string,
): Promise<Transaction[]> {
  await manager.query(
    `SELECT r.id FROM receipts r
      WHERE r.workspace_id = $1
        AND r.transaction_id IN (
          SELECT t.id FROM transactions t WHERE t.workspace_id = $1 AND t.split_group_id = $2
        )
      ORDER BY r.id
        FOR UPDATE`,
    [workspaceId, splitGroupId],
  );
  const parts = await manager.getRepository(Transaction).find({
    where: { workspaceId, splitGroupId },
    order: { id: 'ASC' },
    lock: { mode: 'pessimistic_write' },
  });
  return parts.sort((a, b) => (a.splitIndex ?? 0) - (b.splitIndex ?? 0));
}
