import { type EntityManager, In, type Repository } from 'typeorm';
import { assertRowsRemovable } from '../../../common/utils/tax-lock.util';
import { type Transaction, TransferPairSource } from '../../../entities/transaction.entity';
import type { DeletedRowLinks } from './transaction-delete-links';

/**
 * The mirror rows paired with the given rows and not among them: the other leg
 * "transfer to account" booked (see `TransferPairSource.MIRROR`). Whatever
 * deletes those rows deletes their mirrors too; released on their own they
 * would count as income or spending that never happened. `amongToo` answers the
 * mirrors that are among them as well.
 */
export async function mirrorLegsOf(
  manager: EntityManager,
  workspaceId: string,
  ids: readonly string[],
  { amongToo = false } = {},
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
        AND ($4 OR NOT (mirror.id = ANY($2::uuid[])))`,
    [workspaceId, ids, TransferPairSource.MIRROR, amongToo],
  );
  return rows.map(row => row.id);
}

/**
 * Before replacing a statement's rows: neither they nor their mirror legs (which
 * the database deletes with them) may be on a filed return.
 */
export async function assertStatementRowsRemovable(
  transactions: Repository<Transaction>,
  workspaceId: string,
  statementId: string,
): Promise<void> {
  await assertRowsRemovable(transactions, { statementId, workspaceId });
  const rows = await transactions.find({
    where: { statementId, workspaceId },
    select: { id: true },
  });
  const mirrors = await mirrorLegsOf(
    transactions.manager,
    workspaceId,
    rows.map(row => row.id),
  );
  if (mirrors.length > 0) {
    await assertRowsRemovable(transactions, { workspaceId, id: In(mirrors) });
  }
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
    const mirrors = removed.filter(other => isMirrorOf(other, entry));
    entry.links.mirrors = mirrors.map(other => ({ ...other.row }) as Record<string, unknown>);
    // A receipt on a mirror leg comes back onto it with the leg.
    const receipts = [entry, ...mirrors].flatMap(other => other.links.receipts ?? []);
    if (receipts.length > 0) entry.links.receipts = receipts;
  }
  return kept;
}
