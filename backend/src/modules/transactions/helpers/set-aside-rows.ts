import type { EntityManager } from 'typeorm';

/**
 * `duplicate_match_type` of a row set aside because its statement is in the
 * trash: flagged a duplicate meanwhile, so it holds no fingerprint and no
 * lookup takes it for an original. `trashed:<type>` keeps the match type its
 * copy had, which counts in its place (`duplicate_of_id`) until the statement
 * is restored (see `takeBackRows`).
 */
export const SET_ASIDE = 'trashed';

type Copy = {
  id: string;
  duplicateOfId: string;
  fingerprint: string | null;
  duplicateConfidence: string | null;
  duplicateMatchType: string | null;
};

const lockCopies = (manager: Pick<EntityManager, 'query'>, workspaceId: string) =>
  manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`copies:${workspaceId}`]);

/**
 * Sets aside the counted rows among `rowIds` (a statement going to the trash),
 * and gives each one's copies an original again: hidden behind a row that
 * counts nowhere, the payment would drop out of every total. In each set of
 * copies the earliest one in a statement not in the trash (unlocked first)
 * counts instead and the rest point to it, or all point to a live row that
 * already holds its fingerprint. Copies among `rowIds` go with their original.
 *
 * Takes the lock `deletePromotingCopies` takes. Answers how many copies count now.
 */
export async function setAsideRows(
  manager: Pick<EntityManager, 'transaction'>,
  workspaceId: string,
  rowIds: readonly string[],
): Promise<number> {
  if (rowIds.length === 0) return 0;
  return manager.transaction(async tx => {
    await lockCopies(tx, workspaceId);
    const [setAside] = (await tx.query(
      `UPDATE transactions SET is_duplicate = true, duplicate_of_id = NULL,
              duplicate_confidence = NULL, duplicate_match_type = $3
        WHERE workspace_id = $1 AND id = ANY($2::uuid[]) AND is_duplicate = false
        RETURNING id`,
      [workspaceId, rowIds, SET_ASIDE],
    )) as [Array<{ id: string }>, number];
    if (setAside.length === 0) return 0;
    const copies = (await tx.query(
      `SELECT t.id, t.duplicate_of_id AS "duplicateOfId", t.fingerprint,
              t.duplicate_confidence AS "duplicateConfidence",
              t.duplicate_match_type AS "duplicateMatchType"
         FROM transactions t LEFT JOIN statements s ON s.id = t.statement_id
        WHERE t.workspace_id = $1 AND t.is_duplicate = true
          AND t.duplicate_of_id = ANY($2::uuid[]) AND NOT (t.id = ANY($3::uuid[]))
          AND s.deleted_at IS NULL
        ORDER BY t.tax_locked, t.transaction_date, t.id
        FOR UPDATE OF t`,
      [workspaceId, setAside.map(row => row.id), rowIds],
    )) as Copy[];
    const byOriginal = new Map<string, Copy[]>();
    for (const copy of copies) {
      byOriginal.set(copy.duplicateOfId, [...(byOriginal.get(copy.duplicateOfId) ?? []), copy]);
    }
    let promoted = 0;
    for (const [originalId, group] of byOriginal) {
      promoted += await countInstead(tx, workspaceId, originalId, group);
    }
    return promoted;
  });
}

/** One set of copies: the first counts in the original's place, or all follow a live holder. */
async function countInstead(
  tx: EntityManager,
  workspaceId: string,
  originalId: string,
  group: Copy[],
): Promise<number> {
  const [first, ...rest] = group;
  const [live] = first.fingerprint
    ? ((await tx.query(
        `SELECT id FROM transactions
          WHERE workspace_id = $1 AND fingerprint = $2 AND is_duplicate = false LIMIT 1`,
        [workspaceId, first.fingerprint],
      )) as Array<{ id: string }>)
    : [];
  const holder = live?.id ?? first.id;
  if (!live) {
    await tx.query(
      `UPDATE transactions SET is_duplicate = false, duplicate_of_id = NULL,
              duplicate_confidence = NULL, duplicate_match_type = NULL
        WHERE workspace_id = $1 AND id = $2`,
      [workspaceId, first.id],
    );
  }
  // The original remembers the row in its place and what that copy was.
  await tx.query(
    `UPDATE transactions SET duplicate_of_id = $3, duplicate_confidence = $4,
            duplicate_match_type = $5
      WHERE workspace_id = $1 AND id = $2`,
    [
      workspaceId,
      originalId,
      holder,
      live ? null : first.duplicateConfidence,
      !live && first.duplicateMatchType
        ? `${SET_ASIDE}:${first.duplicateMatchType}`.slice(0, 50)
        : SET_ASIDE,
    ],
  );
  const relinked = (live ? group : rest).map(copy => copy.id);
  if (relinked.length > 0) {
    await tx.query(
      `UPDATE transactions SET duplicate_of_id = $3
        WHERE workspace_id = $1 AND id = ANY($2::uuid[])`,
      [workspaceId, relinked, holder],
    );
  }
  return live ? 0 : 1;
}

/**
 * Rows of statements in the trash that still hold one of `fingerprints` (put
 * there before rows were set aside on the way in) are set aside now, before an
 * import looks for originals: a row in the trash counts nowhere, so a repeat
 * of it is the only copy that would count, and its fingerprint must be free.
 * Takes the copies lock even when there is nothing to set aside, so a restore
 * cannot put a row back between the import's lookup and its save.
 */
export async function setAsideTrashedHolders(
  manager: Pick<EntityManager, 'query' | 'transaction'>,
  workspaceId: string,
  fingerprints: readonly string[],
): Promise<void> {
  if (fingerprints.length === 0) return;
  await lockCopies(manager, workspaceId);
  const rows = (await manager.query(
    `SELECT t.id FROM transactions t JOIN statements s ON s.id = t.statement_id
      WHERE t.workspace_id = $1 AND t.is_duplicate = false AND t.fingerprint = ANY($2::text[])
        AND s.deleted_at IS NOT NULL`,
    [workspaceId, fingerprints],
  )) as Array<{ id: string }>;
  await setAsideRows(
    manager,
    workspaceId,
    rows.map(row => row.id),
  );
}
