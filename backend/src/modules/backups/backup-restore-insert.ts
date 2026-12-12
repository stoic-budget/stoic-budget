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

type SelfLink = { child: string; parent: string };

/** Columns of a table that point at the same table (duplicate_of_id, parent_id, ...). */
function selfLinks(metadata: Pick<EntityMetadata, 'target' | 'foreignKeys'>): SelfLink[] {
  return metadata.foreignKeys
    .filter(
      fk =>
        fk.referencedEntityMetadata.target === metadata.target &&
        fk.columns.length === 1 &&
        fk.referencedColumns.length === 1,
    )
    .map(fk => ({
      child: fk.columns[0].propertyName,
      parent: fk.referencedColumns[0].propertyName,
    }));
}

/**
 * Puts the rows that other rows of the same table point at before those rows,
 * so a chunk never holds a row whose parent comes in a later statement. Rows in
 * a loop (or pointing outside the table) keep their place.
 */
function parentsFirst(rows: ObjectLiteral[], links: SelfLink[]): ObjectLiteral[] {
  const ordered: ObjectLiteral[] = [];
  const placed = new Set<unknown>();
  const waiting = new Map<unknown, ObjectLiteral[]>();
  const present = new Set(links.flatMap(link => rows.map(row => row[link.parent])));
  const place = (row: ObjectLiteral): void => {
    ordered.push(row);
    for (const l of links) {
      placed.add(row[l.parent]);
      for (const child of waiting.get(row[l.parent]) ?? []) place(child);
      waiting.delete(row[l.parent]);
    }
  };
  for (const row of rows) {
    const blocking = links.find(link => {
      const ref = row[link.child];
      return ref != null && present.has(ref) && !placed.has(ref);
    });
    if (!blocking) place(row);
    else waiting.set(row[blocking.child], [...(waiting.get(row[blocking.child]) ?? []), row]);
  }
  for (const rest of waiting.values()) ordered.push(...rest);
  return ordered;
}

/**
 * Inserts a table's rows in statements small enough for Postgres: one insert
 * for the whole table failed from about 800 transactions (82 columns each), and
 * with it the restore. A table that points at itself is sorted parents-first
 * when it needs more than one statement, because Postgres checks those
 * references per statement.
 */
export async function insertInChunks(
  manager: EntityManager,
  metadata: Pick<EntityMetadata, 'target' | 'columns' | 'foreignKeys'>,
  rows: ObjectLiteral[],
): Promise<void> {
  const chunkSize = Math.max(
    1,
    Math.floor(MAX_BOUND_VALUES / Math.max(1, metadata.columns.length)),
  );
  const links = rows.length > chunkSize ? selfLinks(metadata) : [];
  const ordered = links.length > 0 ? parentsFirst(rows, links) : rows;
  const repository = manager.getRepository(metadata.target);
  for (let start = 0; start < ordered.length; start += chunkSize) {
    await repository.insert(ordered.slice(start, start + chunkSize));
  }
}
