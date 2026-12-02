import type { EntityManager } from 'typeorm';

/**
 * `duplicate_match_type` of a row set aside because its statement is in the
 * trash: flagged a duplicate meanwhile, so it holds no fingerprint and no
 * lookup takes it for an original. Two kinds, each `<kind>:<match type>` when
 * a match type is kept:
 * - `trashed`: the row counted. `duplicate_of_id` is the copy counting in its
 *   place (its stand-in), and the match type and confidence are what that copy
 *   was before; restoring gives the row its place back (see `takeBackRows`).
 * - `trashed-copy`: the row counted as a stand-in for the original it points
 *   to; the match type and confidence are its own as that original's copy.
 */
export const SET_ASIDE = 'trashed';
export const SET_ASIDE_COPY = 'trashed-copy';

/** SQL true when the row's match type (`column`) marks it set aside as `kind`. */
export const setAsideAs = (column: string, kind: string) =>
  `(COALESCE(${column}, '') = '${kind}' OR COALESCE(${column}, '') LIKE '${kind}:%')`;

export const setAsideType = (kind: string, matchType: string | null) =>
  matchType ? `${kind}:${matchType}`.slice(0, 50) : kind;

/** The match type a set-aside row keeps after its kind, if any. */
export const keptMatchType = (marker: string | null): string | null =>
  marker?.includes(':') ? marker.slice(marker.indexOf(':') + 1) : null;

export type Copy = {
  id: string;
  duplicateOfId: string;
  fingerprint: string | null;
  duplicateConfidence: string | null;
  duplicateMatchType: string | null;
};

type Standing = {
  id: string;
  standInId: string;
  duplicateConfidence: string | null;
  duplicateMatchType: string;
};

export const lockCopies = (manager: Pick<EntityManager, 'query'>, workspaceId: string) =>
  manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`copies:${workspaceId}`]);

/**
 * The copies of `originalIds` in statements not in the trash (or in none),
 * earliest first, each reported as a copy of the one of `originalIds` it goes
 * back to: also those reaching it through other copies on the way (a copy in
 * the trash, a stand-in set aside in turn), so no live copy is left behind.
 */
export const liveCopiesOf = (
  tx: Pick<EntityManager, 'query'>,
  workspaceId: string,
  originalIds: readonly string[],
  except: readonly string[],
): Promise<Copy[]> =>
  tx.query(
    `WITH RECURSIVE tree(id, root, depth) AS (
       SELECT c.id, c.duplicate_of_id, 1 FROM transactions c
        WHERE c.workspace_id = $1 AND c.is_duplicate = true
          AND c.duplicate_of_id = ANY($2::uuid[]) AND NOT (c.id = ANY($3::uuid[]))
       UNION
       SELECT c.id, tree.root, tree.depth + 1 FROM transactions c JOIN tree ON c.duplicate_of_id = tree.id
        WHERE c.workspace_id = $1 AND c.is_duplicate = true
          AND NOT (c.id = ANY($3::uuid[])) AND tree.depth < 8
     )
     SELECT t.id, reached.root AS "duplicateOfId", t.fingerprint,
            t.duplicate_confidence AS "duplicateConfidence",
            t.duplicate_match_type AS "duplicateMatchType"
       FROM (SELECT DISTINCT ON (id) id, root FROM tree ORDER BY id, depth) reached
       JOIN transactions t ON t.id = reached.id
       LEFT JOIN statements s ON s.id = t.statement_id
      WHERE s.deleted_at IS NULL
        AND NOT ${setAsideAs('t.duplicate_match_type', SET_ASIDE)}
        AND NOT ${setAsideAs('t.duplicate_match_type', SET_ASIDE_COPY)}
      ORDER BY t.tax_locked, t.transaction_date, t.id
      FOR UPDATE OF t`,
    [workspaceId, originalIds, except],
  );

/**
 * Sets aside the counted rows among `rowIds` (a statement going to the trash),
 * and gives each one's copies an original again: hidden behind a row that
 * counts nowhere, the payment would drop out of every total. A row that was
 * itself standing in for an original in the trash is set aside as that
 * original's copy, and its copies stand in for the original next. Copies among
 * `rowIds` go with their original.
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
    const counted = (await tx.query(
      `SELECT id FROM transactions
        WHERE workspace_id = $1 AND id = ANY($2::uuid[]) AND is_duplicate = false
        ORDER BY id FOR UPDATE`,
      [workspaceId, rowIds],
    )) as Array<{ id: string }>;
    if (counted.length === 0) return 0;
    const ids = counted.map(row => row.id);
    const standing = (await tx.query(
      `SELECT id, duplicate_of_id AS "standInId", duplicate_confidence AS "duplicateConfidence",
              duplicate_match_type AS "duplicateMatchType"
         FROM transactions
        WHERE workspace_id = $1 AND duplicate_of_id = ANY($2::uuid[])
          AND ${setAsideAs('duplicate_match_type', SET_ASIDE)}
        FOR UPDATE`,
      [workspaceId, ids],
    )) as Standing[];
    const originalOf = new Map(standing.map(row => [row.standInId, row]));
    for (const id of ids) {
      const original = originalOf.get(id);
      await tx.query(
        `UPDATE transactions SET is_duplicate = true, duplicate_of_id = $3,
                duplicate_confidence = $4, duplicate_match_type = $5
          WHERE workspace_id = $1 AND id = $2`,
        original
          ? [
              workspaceId,
              id,
              original.id,
              original.duplicateConfidence,
              setAsideType(SET_ASIDE_COPY, keptMatchType(original.duplicateMatchType)),
            ]
          : [workspaceId, id, null, null, SET_ASIDE],
      );
      if (original) await recordStandIn(tx, workspaceId, original.id, null);
    }
    // A stand-in's original may have copies of its own left pointing to it:
    // they are copies of the same payment, and may stand in next.
    const originals = standing.map(row => row.id);
    const byOriginal = new Map<string, Copy[]>();
    for (const copy of await liveCopiesOf(tx, workspaceId, [...ids, ...originals], rowIds)) {
      const key = originalOf.get(copy.duplicateOfId)?.id ?? copy.duplicateOfId;
      byOriginal.set(key, [...(byOriginal.get(key) ?? []), copy]);
    }
    let promoted = 0;
    for (const [id, group] of byOriginal) {
      promoted += await standInFor(tx, workspaceId, id, group);
    }
    return promoted;
  });
}

/** Writes on a set-aside original which copy stands in for it (`null`: none) and what it was. */
async function recordStandIn(
  tx: Pick<EntityManager, 'query'>,
  workspaceId: string,
  originalId: string,
  copy: Copy | null,
): Promise<void> {
  await tx.query(
    `UPDATE transactions SET duplicate_of_id = $3, duplicate_confidence = $4,
            duplicate_match_type = $5
      WHERE workspace_id = $1 AND id = $2`,
    [
      workspaceId,
      originalId,
      copy?.id ?? null,
      copy?.duplicateConfidence ?? null,
      setAsideType(SET_ASIDE, copy?.duplicateMatchType ?? null),
    ],
  );
}

/**
 * One set of copies of an original that counts nowhere (`recordOn`, set aside
 * as `trashed`): the first counts in its place and the rest point to it. When a
 * live row already holds the first one's fingerprint the payment counts there
 * and nothing changes, so a restore undoes the trash exactly. Answers 1 when a
 * copy now counts.
 */
export async function standInFor(
  tx: EntityManager,
  workspaceId: string,
  recordOn: string | null,
  group: Copy[],
): Promise<number> {
  const [first, ...rest] = group;
  if (first.fingerprint) {
    // A row of a statement trashed before rows were set aside gives it up first.
    await setAsideTrashedHolders(tx, workspaceId, [first.fingerprint]);
    const [live] = (await tx.query(
      `SELECT t.id FROM transactions t LEFT JOIN statements s ON s.id = t.statement_id
        WHERE t.workspace_id = $1 AND t.fingerprint = $2 AND t.is_duplicate = false
          AND s.deleted_at IS NULL LIMIT 1`,
      [workspaceId, first.fingerprint],
    )) as Array<{ id: string }>;
    if (live) return 0;
  }
  await tx.query(
    `UPDATE transactions SET is_duplicate = false, duplicate_of_id = NULL,
            duplicate_confidence = NULL, duplicate_match_type = NULL
      WHERE workspace_id = $1 AND id = $2`,
    [workspaceId, first.id],
  );
  if (recordOn) await recordStandIn(tx, workspaceId, recordOn, first);
  if (rest.length > 0) {
    await tx.query(
      `UPDATE transactions SET duplicate_of_id = $3
        WHERE workspace_id = $1 AND id = ANY($2::uuid[])`,
      [workspaceId, rest.map(copy => copy.id), first.id],
    );
  }
  return 1;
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
