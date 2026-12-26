import type { ReactNode } from 'react';

/**
 * Why nothing at all was read from a PDF: it is locked with a password, it is
 * cut short or not a PDF (damaged), or it is whole but nothing on the server
 * opens it (unreadable).
 */
export type UnreadFile = 'locked' | 'damaged' | 'unreadable';

type UnreadDetails = {
  passwordRequired?: boolean | null;
  fileDamaged?: boolean | null;
  fileUnreadable?: boolean | null;
};

/** The reason a statement's file gave nothing to read, or null when it was read. */
export function unreadFile(parsingDetails?: UnreadDetails | null): UnreadFile | null {
  if (parsingDetails?.passwordRequired) {
    return 'locked';
  }
  if (parsingDetails?.fileDamaged) {
    return 'damaged';
  }
  return parsingDetails?.fileUnreadable ? 'unreadable' : null;
}

type UnreadText = Record<
  | 'statusLocked'
  | 'lockedWhy'
  | 'statusDamaged'
  | 'damagedWhy'
  | 'statusUnreadable'
  | 'unreadableWhy',
  ReactNode
>;

/** What an unread file is called, and what to do about it, in the statements list's words. */
export function unreadWords(
  unread: UnreadFile,
  text: UnreadText,
): { status: ReactNode; why: ReactNode } {
  if (unread === 'locked') {
    return { status: text.statusLocked, why: text.lockedWhy };
  }
  if (unread === 'damaged') {
    return { status: text.statusDamaged, why: text.damagedWhy };
  }
  return { status: text.statusUnreadable, why: text.unreadableWhy };
}
