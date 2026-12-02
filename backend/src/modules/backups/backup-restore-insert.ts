import type { EntityManager } from 'typeorm';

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
