/** Why nothing at all was read from a PDF: it is locked with a password, or it does not open as a PDF. */
export type UnreadFile = 'locked' | 'damaged';

type UnreadDetails = { passwordRequired?: boolean | null; fileDamaged?: boolean | null };

/** The reason a statement's file gave nothing to read, or null when it was read. */
export function unreadFile(parsingDetails?: UnreadDetails | null): UnreadFile | null {
  if (parsingDetails?.passwordRequired) {
    return 'locked';
  }
  return parsingDetails?.fileDamaged ? 'damaged' : null;
}
