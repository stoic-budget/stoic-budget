import type { EntityManager } from 'typeorm';
import { TransferPairSource } from '../../../entities/transaction.entity';

/**
 * The mirror rows paired with the given rows and not among them: the other leg
 * "transfer to account" booked (see `TransferPairSource.MIRROR`). Whatever
 * deletes those rows deletes their mirrors too; released on their own they
 * would count as income or spending that never happened.
 */
export async function mirrorLegsOf(
  manager: EntityManager,
  workspaceId: string,
  ids: readonly string[],
): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows: Array<{ id: string }> = await manager.query(
    `SELECT DISTINCT mirror.id
       FROM transactions t
       JOIN transactions mirror
         ON mirror.workspace_id = t.workspace_id
        AND mirror.transfer_pair_id = t.transfer_pair_id AND mirror.id <> t.id
      WHERE t.workspace_id = $1 AND t.id = ANY($2::uuid[])
        AND mirror.transfer_pair_source = $3
        AND NOT (mirror.id = ANY($2::uuid[]))`,
    [workspaceId, ids, TransferPairSource.MIRROR],
  );
  return rows.map(row => row.id);
}
