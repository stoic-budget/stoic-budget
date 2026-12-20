import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { appError } from '../../common/errors/app-error';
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
const FOLLOWS = 't.crypto_wallet_id IS NOT NULL AND t.budgets_set_by_hand = false';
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
 * When rows join a payee whose rule counts its transfers: how many of them it
 * would tick now (perhaps none); `null` when the payee has no rule. Naming an
 * address into such a payee asks first, whatever the number, since the
 * address's later transfers will count too. The payee is read `FOR SHARE`, as
 * `followPayeeFlags` reads it, so the answer holds until the naming commits.
 */
export async function ruleOnJoin(
  manager: EntityManager,
  workspaceId: string,
  payeeId: string,
  ids: readonly string[],
): Promise<number | null> {
  const [payee] = await manager.query(
    'SELECT counts_as_flow FROM payees WHERE workspace_id = $1 AND id = $2 FOR SHARE',
    [workspaceId, payeeId],
  );
  if (!payee?.counts_as_flow) {
    return null;
  }
  const [row] = await manager.query(
    `SELECT COUNT(*)::int AS count FROM transactions t
      WHERE t.workspace_id = $1 AND t.id = ANY($2::uuid[])
        AND t.counts_as_flow = false AND ${COUNTABLE}`,
    [workspaceId, ids],
  );
  return row?.count ?? 0;
}

/**
 * An address joining a payee whose rule counts its transfers asks first,
 * whatever the number: refused (409, with how many past transfers would start
 * counting) until `confirmed`, since its later transfers will count as well.
 * Naming an address and picking a payee for one of its rows both come here; a
 * row that is no address's, or stays on its payee, joins nothing.
 */
export async function confirmAddressJoin(
  manager: EntityManager,
  workspaceId: string,
  join: {
    payeeKey: string | null;
    from: string | null;
    to: string;
    ids: readonly string[];
    confirmed: true | null | undefined;
  },
): Promise<number | null> {
  if (!join.payeeKey?.startsWith('crypto:') || join.from === join.to) {
    return null;
  }
  const starting = await ruleOnJoin(manager, workspaceId, join.to, join.ids);
  if (starting !== null && join.confirmed !== true) {
    throw new ConflictException(appError('CRYPTO_ADDRESS_STARTS_COUNTING', { count: starting }));
  }
  return starting;
}

/**
 * A merge into a payee whose rule counts its transfers asks first when the
 * payees folded in bring an address, or rows the rule would tick: refused (409,
 * with how many past transfers would start counting) until `confirmed`, as
 * naming the address is. Answers what the merge's audit event records of it.
 */
export async function confirmMergeJoin(
  manager: EntityManager,
  workspaceId: string,
  targetId: string,
  sourceIds: readonly string[],
  { countTransfers }: { countTransfers?: true | null },
): Promise<{ countTransfers?: true; transfers?: number }> {
  const [payee] = await manager.query(
    'SELECT counts_as_flow FROM payees WHERE workspace_id = $1 AND id = $2 FOR SHARE',
    [workspaceId, targetId],
  );
  if (!payee?.counts_as_flow) {
    return {};
  }
  // The payees folded in are locked as the merge will delete them anyway: an
  // address named into one meanwhile waits, and is then counted below.
  await manager.query(
    'SELECT id FROM payees WHERE workspace_id = $1 AND id = ANY($2::uuid[]) FOR UPDATE',
    [workspaceId, sourceIds],
  );
  const [row] = await manager.query(
    `SELECT (SELECT COUNT(*)::int FROM transactions t
              WHERE t.workspace_id = $1 AND t.payee_id = ANY($2::uuid[])
                AND t.counts_as_flow = false AND ${COUNTABLE}) AS count,
            EXISTS (SELECT 1 FROM payee_aliases
                     WHERE workspace_id = $1 AND payee_id = ANY($2::uuid[])
                       AND payee_key LIKE 'crypto:%') AS brings`,
    [workspaceId, sourceIds],
  );
  const starting: number = row?.count ?? 0;
  if (!row?.brings && starting === 0) {
    return {};
  }
  if (countTransfers !== true) {
    throw new ConflictException(appError('CRYPTO_ADDRESS_STARTS_COUNTING', { count: starting }));
  }
  return { countTransfers, transfers: starting };
}

/**
 * Points the row's payee key at the payee it is moved to, so the next import of
 * that descriptor, or the next transfer with that address, lands there too. An
 * address moving into a payee that counts asks first (`confirmAddressJoin`).
 */
export async function pointRowAlias(
  manager: EntityManager,
  workspaceId: string,
  row: { id: string; payeeKey: string | null; payeeId: string | null },
  payeeId: string,
  confirmed: true | null | undefined,
): Promise<void> {
  if (!row.payeeKey) {
    return;
  }
  await confirmAddressJoin(manager, workspaceId, {
    payeeKey: row.payeeKey,
    from: row.payeeId,
    to: payeeId,
    ids: [row.id],
    confirmed,
  });
  await manager.query(
    `INSERT INTO payee_aliases (workspace_id, payee_key, payee_id) VALUES ($1, $2, $3)
     ON CONFLICT (workspace_id, payee_key) DO UPDATE SET payee_id = EXCLUDED.payee_id`,
    [workspaceId, row.payeeKey, payeeId],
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
