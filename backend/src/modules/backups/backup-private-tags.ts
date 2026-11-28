/** The join tables that link a record to a tag, by their tag column. */
const TAG_LINK_TABLES = ['statement_tags', 'transaction_tags', 'receipt_tags', 'payable_tags'];

/**
 * A backup and a version hold no private tag (BackupDataService.collect
 * leaves them out), so they hold no link to one either: which rows carry a
 * member's private tag is theirs alone, and the workspace's owner reads the
 * backup. Links to tags the backup does carry stay.
 */
export function withoutPrivateTagLinks(collections: Record<string, unknown[]>): void {
  const kept = new Set(
    (collections.tags ?? []).map(tag => (tag as Record<string, unknown>).id).filter(Boolean),
  );
  // A habit's remembered payees are its owner's too: which places they mark.
  if (collections.habit_payees) {
    collections.habit_payees = collections.habit_payees.filter(row =>
      kept.has((row as Record<string, unknown>).tagId),
    );
  }
  for (const table of TAG_LINK_TABLES) {
    const links = collections[table];
    if (links) {
      collections[table] = links.filter(link => kept.has((link as Record<string, unknown>).tag_id));
    }
  }
}
