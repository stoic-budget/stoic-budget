import type { EntityManager } from 'typeorm';
import { SET_ASIDE, setAsideRows } from './set-aside-rows';

type SetAside = {
  id: string;
  duplicateOfId: string | null;
  fingerprint: string | null;
  duplicateConfidence: string | null;
  duplicateMatchType: string;
};

type Holder = { id: string; taxLocked: boolean };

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
 * Statements back from the trash: each row set aside takes its place again,
 * and the row that counted instead (the copy it remembers, or any row that
 * took its fingerprint meanwhile, a later upload of the same days) becomes
 * its copy again, with the copies that followed it. A row on a filed return
 * keeps its place: the restored row becomes its copy instead.
 */
export async function takeBackStatementRows(
  manager: EntityManager,
  workspaceId: string,
  statementIds: readonly string[],
): Promise<void> {
  if (statementIds.length === 0) return;
  await manager.transaction(async tx => {
    await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`copies:${workspaceId}`]);
    const rows = (await tx.query(
      `SELECT id, duplicate_of_id AS "duplicateOfId", fingerprint,
              duplicate_confidence AS "duplicateConfidence",
              duplicate_match_type AS "duplicateMatchType"
         FROM transactions
        WHERE workspace_id = $1 AND statement_id = ANY($2::uuid[]) AND is_duplicate = true
          AND (duplicate_match_type = $3 OR duplicate_match_type LIKE $3 || ':%')
        ORDER BY id FOR UPDATE`,
      [workspaceId, statementIds, SET_ASIDE],
    )) as SetAside[];
    for (const row of rows) {
      await takeBack(tx, workspaceId, row);
    }
  });
}

async function takeBack(tx: EntityManager, workspaceId: string, row: SetAside): Promise<void> {
  const holders = (await tx.query(
    `SELECT id, tax_locked AS "taxLocked" FROM transactions
      WHERE workspace_id = $1 AND is_duplicate = false AND id <> $2
        AND (id = $3 OR fingerprint = $4)
      ORDER BY tax_locked DESC, id FOR UPDATE`,
    [workspaceId, row.id, row.duplicateOfId, row.fingerprint],
  )) as Holder[];
  const locked = holders.find(holder => holder.taxLocked);
  if (locked) {
    await tx.query(
      `UPDATE transactions SET duplicate_of_id = $3, duplicate_confidence = NULL,
              duplicate_match_type = NULL
        WHERE workspace_id = $1 AND id = $2`,
      [workspaceId, row.id, locked.id],
    );
    return;
  }
  const kept = row.duplicateMatchType.slice(SET_ASIDE.length + 1) || null;
  for (const holder of holders) {
    const partner = holder.id === row.duplicateOfId;
    await tx.query(
      `UPDATE transactions SET is_duplicate = true, duplicate_of_id = $3,
              duplicate_confidence = $4, duplicate_match_type = $5
        WHERE workspace_id = $1 AND id = $2`,
      [
        workspaceId,
        holder.id,
        row.id,
        partner ? row.duplicateConfidence : null,
        partner ? kept : null,
      ],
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

/**
 * How many rows elsewhere would count in place of this statement's rows were
 * it trashed: one per row of it that a row outside it copies, in a statement
 * not in the trash (or in none).
 */
export async function copiesElsewhere(
  manager: Pick<EntityManager, 'query'>,
  workspaceId: string,
  statementId: string,
): Promise<number> {
  const [found] = (await manager.query(
    `SELECT COUNT(DISTINCT o.id)::int AS count
       FROM transactions o
       JOIN transactions c ON c.duplicate_of_id = o.id AND c.workspace_id = o.workspace_id
       LEFT JOIN statements s ON s.id = c.statement_id
      WHERE o.workspace_id = $1 AND o.statement_id = $2 AND o.is_duplicate = false
        AND c.is_duplicate = true AND c.statement_id IS DISTINCT FROM $2
        AND s.deleted_at IS NULL`,
    [workspaceId, statementId],
  )) as Array<{ count: number }>;
  return found?.count ?? 0;
}
