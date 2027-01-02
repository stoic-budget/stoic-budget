import { setTimeout } from 'node:timers/promises';

/** Something that runs SQL and returns the rows: an EntityManager, or a shim over pg. */
type Runner = { query: (sql: string, params?: unknown[]) => Promise<unknown> };

const BATCH = 1000;
const FIRST_ID = '00000000-0000-0000-0000-000000000000';
/** How long rows locked by someone else are waited for: 100 tries, 100 ms apart. */
const LOCKED_TRIES = 100;
const LOCKED_WAIT_MS = 100;

/** `meta` with the keys in $3 replaced by $2; keys it lacks and null values stay. */
const META_WITHOUT = `CASE WHEN jsonb_typeof(meta) IS DISTINCT FROM 'object' THEN meta ELSE COALESCE((
  SELECT jsonb_object_agg(k, CASE WHEN k = ANY($3::text[]) AND v <> 'null'::jsonb THEN to_jsonb($2::text) ELSE v END)
    FROM jsonb_each(meta) AS e(k, v)), '{}'::jsonb) END`;

/** `diff.<side>.email` replaced by $2 where the diff is a before/after object. */
const diffSide = (inner: string, side: 'before' | 'after') =>
  `CASE WHEN jsonb_typeof(${inner} -> '${side}') = 'object' AND ${inner} -> '${side}' ? 'email'
    THEN jsonb_set(${inner}, '{${side},email}', to_jsonb($2::text)) ELSE ${inner} END`;

/** `where` reads the match as $1; `set` reads the placeholder as $2 and the meta keys as $3. */
type Pass = { match: string; where: string; set: string; keys: string[] };

/**
 * A forgotten account's address in `audit_events` (#1213). The rows stay (who
 * did what is still visible); only the address goes, replaced by the placeholder
 * the account itself now carries. Four places hold it:
 * - `actor_label` of what the person did (matched by `actor_id`);
 * - `meta.email`, `meta.oldEmail`, `meta.newEmail` and `diff.before/after.email`
 *   of events about the account itself (matched by entity id);
 * - `meta.email` of member events (matched by `meta.userId`);
 * - `meta.email` of invitation events, which carry no user id (matched by the
 *   old address, trimmed and lower-case like invitations are).
 * Each match is walked in batches by id, so no statement or lock is long, and
 * rerunning is harmless. An account deletion runs it after its transaction has
 * committed (forgetDeletedAccount), each batch on its own. It never waits for a row
 * lock, so it cannot be half of a deadlock with a workspace deletion, whose cascade
 * rewrites the same rows (#1877). The expression indexes of
 * `AuditEventsAddressIndexes` serve the last two matches.
 */
export async function redactAuditAddress(
  db: Runner,
  who: { userId: string; address: string | null; placeholder: string },
): Promise<void> {
  const { userId, address, placeholder } = who;
  const passes: Pass[] = [
    {
      match: userId,
      where: `actor_type = 'user' AND actor_id = $1::uuid`,
      set: 'actor_label = $2',
      keys: [],
    },
    {
      match: userId,
      where: `entity_type = 'user' AND entity_id = $1::uuid`,
      set: `meta = ${META_WITHOUT}, diff = ${diffSide(diffSide('diff', 'before'), 'after')}`,
      keys: ['email', 'oldEmail', 'newEmail'],
    },
    {
      match: userId,
      where: `meta ->> 'userId' = $1 AND meta ->> 'email' IS NOT NULL`,
      set: `meta = ${META_WITHOUT}`,
      keys: ['email'],
    },
  ];
  if (address) {
    passes.push({
      match: address.trim().toLowerCase(),
      where: `lower(btrim(meta ->> 'email')) = $1 AND meta ->> 'email' IS NOT NULL`,
      set: `meta = ${META_WITHOUT}`,
      keys: ['email'],
    });
  }

  for (const pass of passes) {
    let last = FIRST_ID;
    for (;;) {
      const rows = (await db.query(
        `SELECT id FROM audit_events WHERE ${pass.where} AND id > $2::uuid ORDER BY id LIMIT ${BATCH}`,
        [pass.match, last],
      )) as Array<{ id: string }>;
      if (!rows.length) break;
      await rewriteUnlocked(
        db,
        pass,
        rows.map(row => row.id),
        placeholder,
      );
      if (rows.length < BATCH) break;
      last = rows[rows.length - 1].id;
    }
  }
}

/**
 * Rewrites the rows nobody else holds and comes back for the rest (SKIP LOCKED).
 * Throws if some stay locked, so that the caller keeps the redaction pending.
 */
async function rewriteUnlocked(
  db: Runner,
  pass: Pass,
  ids: string[],
  placeholder: string,
): Promise<void> {
  let pending = ids;
  for (let attempt = 0; attempt < LOCKED_TRIES; attempt++) {
    if (attempt > 0) await setTimeout(LOCKED_WAIT_MS);
    const done = (await db.query(
      `WITH done AS (
        UPDATE audit_events SET ${pass.set} WHERE id IN (
          SELECT id FROM audit_events WHERE id = ANY($1::uuid[]) FOR NO KEY UPDATE SKIP LOCKED
        ) RETURNING id
      ) SELECT id FROM done`,
      [pending, placeholder, ...(pass.keys.length ? [pass.keys] : [])],
    )) as Array<{ id: string }>;
    const written = new Set(done.map(row => row.id));
    pending = pending.filter(id => !written.has(id));
    if (pending.length === 0) return;
    // A row deleted meanwhile has nothing left to redact.
    const left = (await db.query('SELECT id FROM audit_events WHERE id = ANY($1::uuid[])', [
      pending,
    ])) as Array<{ id: string }>;
    pending = left.map(row => row.id);
    if (pending.length === 0) return;
  }
  throw new Error(`${pending.length} audit rows stayed locked`);
}
