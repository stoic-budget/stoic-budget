const MS_PER_DAY = 1000 * 60 * 60 * 24;

export type TrashEntityType = 'statement' | 'table' | 'workspace';

const normalizeValue = (value: unknown): string => {
  if (typeof value !== 'string') {
    return '';
  }
  return value.trim().toLowerCase();
};

export const resolveTrashEntityType = (file: Record<string, unknown>): TrashEntityType => {
  const rawType =
    normalizeValue(file.entityType) ||
    normalizeValue(file.itemType) ||
    normalizeValue(file.resourceType) ||
    normalizeValue(file.objectType) ||
    normalizeValue(file.type);

  if (rawType.includes('workspace')) {
    return 'workspace';
  }
  if (rawType.includes('table')) {
    return 'table';
  }
  return 'statement';
};

export const resolvePermanentDeletionDate = (
  deletedAt: string | null | undefined,
  ttlDays: number,
): Date | null => {
  if (!deletedAt) {
    return null;
  }

  const deletedDate = new Date(deletedAt);
  if (Number.isNaN(deletedDate.getTime())) {
    return null;
  }

  return new Date(deletedDate.getTime() + ttlDays * MS_PER_DAY);
};

/**
 * What a restore tells the user: the plain "restored", and, when rows stored
 * while the document was in the trash were treated as copies of its rows, how many.
 * `answer` is the restore's response, unchecked.
 */
export const restoredMessage = (tx: (path: string[]) => string, answer: unknown): string => {
  const copies = (answer as { copies?: unknown } | null)?.copies;
  if (typeof copies !== 'number' || copies <= 0) {
    return tx(['trash', 'restoreSuccess']);
  }
  return tx(['trash', 'restoreCopies']).replace('{count}', String(copies));
};
