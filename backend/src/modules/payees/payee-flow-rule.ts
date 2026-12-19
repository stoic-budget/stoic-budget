import type { EntityManager } from 'typeorm';

/**
 * "Every transfer to this address counts as income or spending": the flag on
 * an address's payee (`Payee.countsAsFlow`), carried onto its rows as
 * `Transaction.countsAsFlow`, which is all the flows predicate reads. A row not
 * set by hand follows its payee's flag; turning the flag on or off, a sync, a
 * naming, a merge or "this name is somebody else" each bring its rows in line.
 *
 * Every guard sits in the UPDATE's own WHERE, never in a read before it: a sync
 * pairs a swap's legs right after it writes them, and the pair's trigger clears
 * the tick (migration 1796251300000), so a row paired in between is not
 * counted as changed and is not ticked again.
 *
 * Left alone, either way:
 * - a row a person counted in or left out by hand (`budgets_set_by_hand`);
 * - a private row: one member's address rule does not move another member's
 *   private figures (as "apply the payee's category to past rows");
 * - any row that is not a crypto row: a bank row of the same payee.
 * Not ticked, as the drawer refuses them too: a transfer leg, a row with no
 * amount (no price for its day), a suspected duplicate, and a row a rule left
 * out of budgets (it counts nowhere, and ticking would quietly undo the rule).
 */
const FOLLOWS = `t.crypto_wallet_id IS NOT NULL AND t.budgets_set_by_hand = false AND t.is_private = false`;
const COUNTABLE = `${FOLLOWS} AND t.transfer_pair_id IS NULL AND t.amount IS NOT NULL
  AND t.excluded_from_budgets = false AND t.is_duplicate = false`;

/** The guard for rows moving to `countsAsFlow`: ticking asks more than unticking. */
const guardFor = (countsAsFlow: boolean) => (countsAsFlow ? COUNTABLE : FOLLOWS);

/** node-postgres hands back [rows, count] for an UPDATE … RETURNING through TypeORM. */
const returnedIds = (result: unknown[]): string[] =>
  ((Array.isArray(result[0]) ? result[0] : result) as Array<{ id: string }>).map(row => row.id);

/** How many of the payee's rows `setPayeeRows` would change now: what the switch asks before. */
export async function countPayeeRowChanges(
  manager: EntityManager,
  workspaceId: string,
  payeeId: string,
  countsAsFlow: boolean,
): Promise<number> {
  const [row] = await manager.query(
    `SELECT COUNT(*)::int AS count FROM transactions t
      WHERE t.workspace_id = $1 AND t.payee_id = $2 AND t.counts_as_flow <> $3
        AND ${guardFor(countsAsFlow)}`,
    [workspaceId, payeeId, countsAsFlow],
  );
  return row?.count ?? 0;
}

/** Gives the payee's rows its flag; answers the ids it changed. */
export async function setPayeeRows(
  manager: EntityManager,
  workspaceId: string,
  payeeId: string,
  countsAsFlow: boolean,
): Promise<string[]> {
  return returnedIds(
    await manager.query(
      `UPDATE transactions t SET counts_as_flow = $3
        WHERE t.workspace_id = $1 AND t.payee_id = $2 AND t.counts_as_flow <> $3
          AND ${guardFor(countsAsFlow)}
        RETURNING t.id`,
      [workspaceId, payeeId, countsAsFlow],
    ),
  );
}

/**
 * Rows that just arrived on a payee or left one (a sync, a naming, "this name
 * is somebody else") take the flag of the payee they are on now; a row on no
 * payee, or on one without the flag, is not counted by any address rule.
 */
export async function followPayeeFlags(
  manager: EntityManager,
  workspaceId: string,
  ids: readonly string[],
): Promise<string[]> {
  if (ids.length === 0) {
    return [];
  }
  const ticked = await manager.query(
    `UPDATE transactions t SET counts_as_flow = true
       FROM payees p
      WHERE t.workspace_id = $1 AND t.id = ANY($2::uuid[]) AND t.counts_as_flow = false
        AND p.id = t.payee_id AND p.workspace_id = t.workspace_id AND p.counts_as_flow
        AND ${COUNTABLE}
      RETURNING t.id`,
    [workspaceId, ids],
  );
  const unticked = await manager.query(
    `UPDATE transactions t SET counts_as_flow = false
      WHERE t.workspace_id = $1 AND t.id = ANY($2::uuid[]) AND t.counts_as_flow
        AND ${FOLLOWS}
        AND NOT EXISTS (SELECT 1 FROM payees p
                         WHERE p.id = t.payee_id AND p.workspace_id = t.workspace_id
                           AND p.counts_as_flow)
      RETURNING t.id`,
    [workspaceId, ids],
  );
  return [...returnedIds(ticked), ...returnedIds(unticked)];
}

/** Whether the payee stands for a crypto address: only such a payee takes the flag. */
export async function isAddressPayee(
  manager: EntityManager,
  workspaceId: string,
  payeeId: string,
): Promise<boolean> {
  const [alias] = await manager.query(
    `SELECT 1 FROM payee_aliases
      WHERE workspace_id = $1 AND payee_id = $2 AND payee_key LIKE 'crypto:%' LIMIT 1`,
    [workspaceId, payeeId],
  );
  return Boolean(alias);
}
