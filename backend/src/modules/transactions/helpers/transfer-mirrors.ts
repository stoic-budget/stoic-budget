import type { EntityManager } from 'typeorm';
import { type Transaction, TransferPairSource } from '../../../entities/transaction.entity';
import type { DeletedRowLinks } from './transaction-delete-links';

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
  if (ids.length === 0) {
    return [];
  }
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

type Removed = { row: Transaction; links: DeletedRowLinks };

/**
 * The audit entries of a delete: a mirror deleted with the row it mirrors
 * rides in that row's entry (`links.mirrors`), so one undo brings both back.
 * A mirror deleted on its own keeps an entry of its own.
 */
export function foldMirrors<T extends Removed>(removed: T[]): T[] {
  const isMirrorOf = (mirror: T, entry: T) =>
    mirror !== entry &&
    mirror.row.transferPairSource === TransferPairSource.MIRROR &&
    mirror.row.transferPairId !== null &&
    mirror.row.transferPairId === entry.row.transferPairId;
  const kept = removed.filter(entry => !removed.some(other => isMirrorOf(entry, other)));
  for (const entry of kept) {
    entry.links.mirrors = removed
      .filter(other => isMirrorOf(other, entry))
      .map(other => ({ ...other.row }) as Record<string, unknown>);
  }
  return kept;
}
