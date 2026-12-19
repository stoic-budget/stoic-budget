import type { EntityManager } from 'typeorm';
import { applyRememberedHabits } from '../tags/habit-memory';

/**
 * "Every transfer with this address counts as income or spending": the flag on
 * an address's payee (`Payee.countsAsFlow`), carried onto its rows as
 * `Transaction.countsAsFlow`, which is all the flows predicate reads. A row not
 * set by hand follows its payee's flag; turning the flag on or off, a sync, a
 * naming, moving a row to another payee, "this name is somebody else" and a
 * merge each bring its rows in line.
 *
 * Every guard sits in the UPDATE's own WHERE, never in a read before it: a sync
 * pairs a swap's legs right after it writes them, and the pair's trigger clears
 * the tick (migration 1796251300000), so a row paired in between is not
 * counted as changed and is not ticked again.
 *
 * Never changed, either way: a row a person counted in or left out by hand
 * (`budgets_set_by_hand`), and any row that is not a crypto row (a bank row of
 * the same payee). Not ticked, though unticked when the rule goes off:
 * - a private row: one member's address rule does not move another member's
 *   private figures (as "apply the payee's category to past rows");
 * - what the drawer refuses too: a transfer leg, a row with no amount (no price
 *   for its day);
 * - a suspected duplicate, and a row a rule left out of budgets: it counts
 *   nowhere, and ticking would quietly undo the rule.
 */
const FOLLOWS = `t.crypto_wallet_id IS NOT NULL AND t.budgets_set_by_hand = false`;
const COUNTABLE = `${FOLLOWS} AND t.is_private = false AND t.transfer_pair_id IS NULL
  AND t.amount IS NOT NULL AND t.excluded_from_budgets = false AND t.is_duplicate = false`;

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
 * Rows that just arrived on a payee or left one take the flag of the payee they
 * are on now; a row on no payee is counted by no address rule. The payees are
 * read `FOR SHARE`, so a sync's rows wait for a switch being turned over and
 * then read its new value, instead of the one it is replacing.
 */
export async function followPayeeFlags(
  manager: EntityManager,
  workspaceId: string,
  ids: readonly string[],
): Promise<string[]> {
  if (ids.length === 0) {
    return [];
  }
  const followed = await manager.query(
    `WITH p AS (
       SELECT id, counts_as_flow FROM payees
        WHERE workspace_id = $1
          AND id IN (SELECT payee_id FROM transactions WHERE workspace_id = $1 AND id = ANY($2::uuid[]))
        FOR SHARE)
     UPDATE transactions t SET counts_as_flow = p.counts_as_flow
       FROM p
      WHERE t.workspace_id = $1 AND t.id = ANY($2::uuid[]) AND t.payee_id = p.id
        AND t.counts_as_flow <> p.counts_as_flow
        AND CASE WHEN p.counts_as_flow THEN ${COUNTABLE} ELSE ${FOLLOWS} END
      RETURNING t.id`,
    [workspaceId, ids],
  );
  const unnamed = await manager.query(
    `UPDATE transactions t SET counts_as_flow = false
      WHERE t.workspace_id = $1 AND t.id = ANY($2::uuid[]) AND t.payee_id IS NULL
        AND t.counts_as_flow AND ${FOLLOWS}
      RETURNING t.id`,
    [workspaceId, ids],
  );
  return [...returnedIds(followed), ...returnedIds(unnamed)];
}

/**
 * Of rows that just joined a payee, the ones its rule would tick and are not
 * ticked yet: what naming an address with the name of a payee that counts asks
 * about before it joins. The payee is read `FOR SHARE`, as `followPayeeFlags`
 * reads it, so the answer holds until the naming commits.
 */
export async function rowsTheRuleWouldTick(
  manager: EntityManager,
  workspaceId: string,
  payeeId: string,
  ids: readonly string[],
): Promise<string[]> {
  if (ids.length === 0) {
    return [];
  }
  const rows: Array<{ id: string }> = await manager.query(
    `SELECT t.id FROM transactions t
       JOIN payees p ON p.id = t.payee_id AND p.workspace_id = $1 AND p.counts_as_flow
      WHERE t.workspace_id = $1 AND t.payee_id = $2 AND t.id = ANY($3::uuid[])
        AND t.counts_as_flow = false AND ${COUNTABLE}
        FOR SHARE OF p`,
    [workspaceId, payeeId, ids],
  );
  return rows.map(row => row.id);
}

/**
 * Leaves unticked rows unticked as the person's own choice ("join without
 * counting"), so the payee's rule, now or after it is turned off and on, never
 * ticks them; ticking one in its drawer still does.
 */
export async function keepRowsUnticked(
  manager: EntityManager,
  workspaceId: string,
  ids: readonly string[],
): Promise<void> {
  if (ids.length === 0) {
    return;
  }
  await manager.query(
    `UPDATE transactions SET budgets_set_by_hand = true
      WHERE workspace_id = $1 AND id = ANY($2::uuid[]) AND counts_as_flow = false`,
    [workspaceId, ids],
  );
}

/** Files rows a person moved to a payee: a habit that remembers it marks them, its rule ticks them. */
export async function fileRowsMovedToPayee(
  manager: EntityManager,
  workspaceId: string,
  ids: readonly string[],
): Promise<void> {
  await applyRememberedHabits(manager, ids);
  await followPayeeFlags(manager, workspaceId, ids);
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
