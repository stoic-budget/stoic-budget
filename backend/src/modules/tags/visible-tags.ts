import { type EntityManager, type FindOptionsWhere, In, IsNull } from 'typeorm';
import { Tag } from '../../entities/tag.entity';
import { WorkspaceMember } from '../../entities/workspace-member.entity';

/**
 * `where` for the workspace's tags the viewer may see: the shared ones and,
 * for a member, their own private ones. `extra` narrows both alike.
 */
export function visibleTagWhere(
  workspaceId: string,
  viewerMemberId: string | null,
  extra: FindOptionsWhere<Tag> = {},
): FindOptionsWhere<Tag>[] {
  return [
    { ...extra, workspaceId, ownerMemberId: IsNull() },
    ...(viewerMemberId ? [{ ...extra, workspaceId, ownerMemberId: viewerMemberId }] : []),
  ];
}

/**
 * The tags of `ids` in the workspace that the viewer may see. Another member's
 * private tag is left out like another workspace's: callers that must apply
 * every id compare the count and refuse the rest.
 */
export async function findVisibleTags(
  manager: EntityManager,
  ids: readonly string[],
  workspaceId: string,
  viewerMemberId: string | null,
): Promise<Tag[]> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) {
    return [];
  }
  return manager.getRepository(Tag).find({
    where: visibleTagWhere(workspaceId, viewerMemberId, { id: In(unique) }),
    order: { name: 'ASC' },
  });
}

/**
 * The membership a user reads tags as in a workspace, for code reached by user
 * rather than by workspace request (storage, payables). Null without one: then
 * only shared tags are seen.
 */
export async function tagViewerOf(
  manager: EntityManager,
  workspaceId: string | null | undefined,
  userId: string,
): Promise<string | null> {
  if (!workspaceId) {
    return null;
  }
  const member = await manager
    .getRepository(WorkspaceMember)
    .findOne({ where: { workspaceId, userId }, select: { id: true } });
  return member?.id ?? null;
}
