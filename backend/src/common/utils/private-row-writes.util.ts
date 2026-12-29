import { NotFoundException } from '@nestjs/common';
import type { EntityManager, ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { appError } from '../errors/app-error';
import { PRIVACY_VIEWER_PARAM, readablePrivateSql } from './transaction-privacy.util';

/**
 * Refuses a write that would touch another member's private row: it is not
 * found, as it reads everywhere else. Its comment, amount, payee, tags, links,
 * privacy and very place in the ledger are its owner's to change. A viewer of
 * `null` owns nothing, so every private row is refused to it.
 *
 * `transferLegs` also counts the other leg of a transfer the rows belong to,
 * for a write that changes both legs (unlinking the pair).
 */
export async function assertWritableRows(
  manager: EntityManager,
  workspaceId: string,
  ids: readonly string[],
  viewerMemberId: string | null,
  options: { transferLegs?: boolean } = {},
): Promise<void> {
  if (await touchesHiddenRows(manager, workspaceId, ids, viewerMemberId, options)) {
    throw new NotFoundException(appError('TRANSACTION_NOT_FOUND'));
  }
}

/** Whether `assertWritableRows` refuses these rows, for a caller that says so instead. */
export async function touchesHiddenRows(
  manager: EntityManager,
  workspaceId: string,
  ids: readonly string[],
  viewerMemberId: string | null,
  { transferLegs = false }: { transferLegs?: boolean } = {},
): Promise<boolean> {
  if (ids.length === 0) {
    return false;
  }
  const legs = transferLegs
    ? `OR t.transfer_pair_id IN (
         SELECT transfer_pair_id FROM transactions
          WHERE workspace_id = $1 AND id = ANY($2::uuid[]) AND transfer_pair_id IS NOT NULL)`
    : '';
  const hidden: unknown[] = await manager.query(
    `SELECT 1 FROM transactions t
      WHERE t.workspace_id = $1
        AND t.is_private = true
        AND t.owner_member_id IS DISTINCT FROM $3
        AND (t.id = ANY($2::uuid[]) ${legs})
      LIMIT 1`,
    [workspaceId, [...ids], viewerMemberId],
  );
  return hidden.length > 0;
}

/**
 * Narrows a query over transactions (aliased `alias`) to the rows `writableBy`
 * may write: shared rows and their own private ones; `null` (an import, a
 * scheduled run) none of the private ones. `undefined` leaves the query as is.
 */
export function onlyWritableBy<T extends ObjectLiteral>(
  query: SelectQueryBuilder<T>,
  alias: string,
  writableBy: string | null | undefined,
): SelectQueryBuilder<T> {
  if (writableBy !== undefined) {
    query.andWhere(readablePrivateSql(alias), { [PRIVACY_VIEWER_PARAM]: writableBy });
  }
  return query;
}
