import type { EntityManager } from 'typeorm';
import {
  type Copy,
  keptMatchType,
  lockCopies,
  SET_ASIDE,
  SET_ASIDE_COPY,
  setAsideAs,
  setAsideRows,
  setAsideType,
  standInFor,
} from './set-aside-rows';

type SetAside = {
  id: string;
  duplicateOfId: string | null;
  fingerprint: string | null;
  duplicateConfidence: string | null;
  duplicateMatchType: string;
};

type Holder = { id: string; taxLocked: boolean };

type Linked = {
  id: string;
  isDuplicate: boolean;
  duplicateOfId: string | null;
  duplicateMatchType: string | null;
  trashed: boolean;
};

const COLUMNS = `id, duplicate_of_id AS "duplicateOfId", fingerprint,
  duplicate_confidence AS "duplicateConfidence", duplicate_match_type AS "duplicateMatchType"`;

/** Statements going to the trash: their rows are set aside, their copies elsewhere count instead. */
export async function setAsideStatementRows(
  manager: EntityManager,
  workspaceId: string,
  statementIds: readonly string[],
): Promise<number> {
  if (statementIds.length === 0) return 0;
  const rows = (await manager.query(
    'SELECT id FROM transactions WHERE workspace_id = $1 AND statement_id = ANY($2::uuid[])',
    [workspaceId, statementIds],
  )) as Array<{ id: string }>;
  return setAsideRows(
    manager,
    workspaceId,
    rows.map(row => row.id),
  );
}

/**
 * Statements back from the trash (their `deleted_at` already cleared):
 * - a row that counted takes its place again; the copy standing in for it,
 *   and any row that took its fingerprint meanwhile (a later upload of the
 *   same days), become its copies again. A row on a filed return keeps its
 *   place: the restored row becomes its copy instead;
 * - a row that stood in for an original becomes its copy again when the
 *   original (or another stand-in) counts, and stands in for it otherwise;
 * - a copy whose original counts nowhere (still in the trash) stands in for it.
 */
export async function takeBackStatementRows(
  manager: EntityManager,
  workspaceId: string,
  statementIds: readonly string[],
): Promise<void> {
  if (statementIds.length === 0) return;
  await manager.transaction(async tx => {
    await lockCopies(tx, workspaceId);
    const setAside = (kind: string) =>
      tx.query(
        `SELECT ${COLUMNS} FROM transactions
          WHERE workspace_id = $1 AND statement_id = ANY($2::uuid[]) AND is_duplicate = true
            AND ${setAsideAs('duplicate_match_type', kind)}
          ORDER BY id FOR UPDATE`,
        [workspaceId, statementIds],
      ) as Promise<SetAside[]>;
    for (const row of await setAside(SET_ASIDE)) {
      await takePlace(tx, workspaceId, row, row.duplicateConfidence, true);
    }
    for (const row of await setAside(SET_ASIDE_COPY)) {
      await takeBackStandIn(tx, workspaceId, row);
    }
    await coverOrphans(tx, workspaceId, statementIds);
  });
}

/**
 * The row counts again. Rows counting in its place (`duplicate_of_id`, when
 * `standIn`) or holding its fingerprint become its copies, with the copies
 * that followed them; the stand-in gets its old match back.
 */
async function takePlace(
  tx: EntityManager,
  workspaceId: string,
  row: SetAside,
  confidence: string | null,
  standIn: boolean,
): Promise<void> {
  const holders = (await tx.query(
    `SELECT id, tax_locked AS "taxLocked" FROM transactions
      WHERE workspace_id = $1 AND is_duplicate = false AND id <> $2
        AND (id = $3 OR fingerprint = $4)
      ORDER BY tax_locked DESC, id FOR UPDATE`,
    [workspaceId, row.id, standIn ? row.duplicateOfId : null, row.fingerprint],
  )) as Holder[];
  const locked = holders.find(holder => holder.taxLocked);
  if (locked) {
    await flagCopy(tx, workspaceId, row.id, locked.id, null, null);
    return;
  }
  for (const holder of holders) {
    const partner = standIn && holder.id === row.duplicateOfId;
    await flagCopy(
      tx,
      workspaceId,
      holder.id,
      row.id,
      partner ? confidence : null,
      partner ? keptMatchType(row.duplicateMatchType) : null,
    );
  }
  if (holders.length > 0) {
    await tx.query(
      `UPDATE transactions SET duplicate_of_id = $3
        WHERE workspace_id = $1 AND is_duplicate = true
          AND duplicate_of_id = ANY($2::uuid[]) AND id <> $3`,
      [workspaceId, holders.map(holder => holder.id), row.id],
    );
  }
  await tx.query(
    `UPDATE transactions SET is_duplicate = false, duplicate_of_id = NULL,
            duplicate_confidence = NULL, duplicate_match_type = NULL
      WHERE workspace_id = $1 AND id = $2`,
    [workspaceId, row.id],
  );
}

const flagCopy = (
  tx: Pick<EntityManager, 'query'>,
  workspaceId: string,
  id: string,
  originalId: string,
  confidence: string | null,
  matchType: string | null,
) =>
  tx.query(
    `UPDATE transactions SET is_duplicate = true, duplicate_of_id = $3,
            duplicate_confidence = $4, duplicate_match_type = $5
      WHERE workspace_id = $1 AND id = $2`,
    [workspaceId, id, originalId, confidence, matchType],
  );

/** A row that stood in for an original: its copy again, or its stand-in while it counts nowhere. */
async function takeBackStandIn(
  tx: EntityManager,
  workspaceId: string,
  row: SetAside,
): Promise<void> {
  const original = row.duplicateOfId ? await linked(tx, workspaceId, row.duplicateOfId) : null;
  const counting = original ? await countingFor(tx, workspaceId, original) : null;
  const matchType = keptMatchType(row.duplicateMatchType);
  if (counting) {
    await flagCopy(tx, workspaceId, row.id, counting, row.duplicateConfidence, matchType);
    return;
  }
  await takePlace(tx, workspaceId, row, null, false);
  if (original && isSetAside(original)) {
    await tx.query(
      `UPDATE transactions SET duplicate_of_id = $3, duplicate_confidence = $4,
              duplicate_match_type = $5
        WHERE workspace_id = $1 AND id = $2`,
      [
        workspaceId,
        original.id,
        row.id,
        row.duplicateConfidence,
        setAsideType(SET_ASIDE, matchType),
      ],
    );
  }
}

const isSetAside = (row: Linked) =>
  !!row.duplicateMatchType &&
  (row.duplicateMatchType === SET_ASIDE || row.duplicateMatchType.startsWith(`${SET_ASIDE}:`));

const counts = (row: Linked) => !(row.isDuplicate || row.trashed);

async function linked(
  tx: Pick<EntityManager, 'query'>,
  workspaceId: string,
  id: string,
): Promise<Linked | null> {
  const [row] = (await tx.query(
    `SELECT t.id, t.is_duplicate AS "isDuplicate", t.duplicate_of_id AS "duplicateOfId",
            t.duplicate_match_type AS "duplicateMatchType", s.deleted_at IS NOT NULL AS trashed
       FROM transactions t LEFT JOIN statements s ON s.id = t.statement_id
      WHERE t.workspace_id = $1 AND t.id = $2`,
    [workspaceId, id],
  )) as Linked[];
  return row ?? null;
}

/**
 * The row the payment of `row` counts through: itself, the copy standing in
 * for it while it is set aside, or the row it copies. `null` while it counts
 * nowhere.
 */
async function countingFor(
  tx: Pick<EntityManager, 'query'>,
  workspaceId: string,
  row: Linked,
): Promise<string | null> {
  let current: Linked | null = row;
  for (let hop = 0; current && hop < 5; hop++) {
    if (counts(current)) return current.id;
    if (!current.duplicateOfId) return null;
    const next = await linked(tx, workspaceId, current.duplicateOfId);
    // A set-aside original points to its stand-in, not to an original of its own.
    if (isSetAside(current)) return next && counts(next) ? next.id : null;
    current = next;
  }
  return null;
}

/**
 * Copies in the restored statements whose original counts nowhere (it went
 * to the trash after them): the first of each stands in for it.
 */
async function coverOrphans(
  tx: EntityManager,
  workspaceId: string,
  statementIds: readonly string[],
): Promise<void> {
  const copies = (await tx.query(
    `SELECT ${COLUMNS} FROM transactions
      WHERE workspace_id = $1 AND statement_id = ANY($2::uuid[]) AND is_duplicate = true
        AND duplicate_of_id IS NOT NULL
        AND NOT ${setAsideAs('duplicate_match_type', SET_ASIDE)}
        AND NOT ${setAsideAs('duplicate_match_type', SET_ASIDE_COPY)}
      ORDER BY tax_locked, transaction_date, id FOR UPDATE`,
    [workspaceId, statementIds],
  )) as Copy[];
  const byOriginal = new Map<string, Copy[]>();
  for (const copy of copies) {
    byOriginal.set(copy.duplicateOfId, [...(byOriginal.get(copy.duplicateOfId) ?? []), copy]);
  }
  for (const [id, group] of byOriginal) {
    const original = await linked(tx, workspaceId, id);
    if (!original || (await countingFor(tx, workspaceId, original))) continue;
    if (!original.isDuplicate) {
      // Trashed before rows were set aside: setting it aside promotes its copies.
      await setAsideRows(tx, workspaceId, [original.id]);
    } else if (isSetAside(original)) {
      await standInFor(tx, workspaceId, original.id, group);
    }
  }
}

/**
 * How many rows outside `statementIds` would count in place of their rows
 * were they trashed: one per row of theirs that a row elsewhere copies, in a
 * statement not in the trash (or in none).
 */
export async function copiesElsewhere(
  manager: Pick<EntityManager, 'query'>,
  workspaceId: string,
  statementIds: readonly string[],
): Promise<number> {
  const [found] = (await manager.query(
    `SELECT COUNT(DISTINCT o.id)::int AS count
       FROM transactions o
       JOIN transactions c ON c.duplicate_of_id = o.id AND c.workspace_id = o.workspace_id
       LEFT JOIN statements s ON s.id = c.statement_id
      WHERE o.workspace_id = $1 AND o.statement_id = ANY($2::uuid[]) AND o.is_duplicate = false
        AND c.is_duplicate = true
        AND (c.statement_id IS NULL OR NOT (c.statement_id = ANY($2::uuid[])))
        AND s.deleted_at IS NULL`,
    [workspaceId, statementIds],
  )) as Array<{ count: number }>;
  return found?.count ?? 0;
}
