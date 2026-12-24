import type { EntityManager } from 'typeorm';
import { WorkspaceMember } from '../../entities/workspace-member.entity';

type Reader = { id: string; locale?: string | null } | null | undefined;

/**
 * The language a person reads a workspace's messages in: the one they picked
 * in that workspace (the picker keeps it per workspace), else their account's
 * (the language they picked last), else English.
 */
export function readingLocale(memberLocale: string | null | undefined, user: Reader): string {
  return memberLocale || user?.locale || 'en';
}

/**
 * `readingLocale` for `user` in `workspaceId`. Their membership is looked up
 * unless the caller passes its language (`known`, null when none is picked).
 */
export async function readingLocaleIn(
  manager: EntityManager,
  user: Reader,
  workspaceId: string | null | undefined,
  known?: string | null,
): Promise<string> {
  if (known !== undefined) {
    return readingLocale(known, user);
  }
  const member =
    user && workspaceId
      ? await manager.findOne(WorkspaceMember, {
          where: { workspaceId, userId: user.id },
          select: { id: true, locale: true },
        })
      : null;
  return readingLocale(member?.locale, user);
}
