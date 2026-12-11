import type { EntityManager, EntityMetadata, ObjectLiteral } from 'typeorm';

/** A journal entry as first inserted: a draft has no number and no booking time. */
export const asDraftEntry = (entry: Record<string, unknown>): Record<string, unknown> => ({
  ...entry,
  status: 'draft',
  entryNo: null,
  postedAt: null,
});

/**
 * Marks the restore's transaction, so rows keep their confirm time as the
 * backup has it, NULL included: a row confirmed before #669 stays "before
 * any filing" instead of taking the restore time (AddTransactionVerifiedAt).
 */
export async function markRestoring(manager: EntityManager): Promise<void> {
  await manager.query("SET LOCAL app.restoring = 'on'");
}

// Postgres takes at most 65,535 bound values in one statement; TypeORM binds one
// per column of every row. Kept under it with room to spare.
const MAX_BOUND_VALUES = 60_000;

/**
 * Inserts a table's rows in statements small enough for Postgres: one insert
 * for the whole table failed from about 800 transactions (82 columns each), and
 * with it the restore.
 */
export async function insertInChunks(
  manager: EntityManager,
  metadata: Pick<EntityMetadata, 'target' | 'columns'>,
  rows: ObjectLiteral[],
): Promise<void> {
  const chunkSize = Math.max(
    1,
    Math.floor(MAX_BOUND_VALUES / Math.max(1, metadata.columns.length)),
  );
  const repository = manager.getRepository(metadata.target);
  for (let start = 0; start < rows.length; start += chunkSize) {
    await repository.insert(rows.slice(start, start + chunkSize));
  }
}
