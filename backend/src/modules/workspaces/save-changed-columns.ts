import { isDeepStrictEqual } from 'node:util';
import type { Repository } from 'typeorm';
import { resetWorkspaceZoneCache } from '../../common/utils/workspace-time-zone.util';
import type { Workspace } from '../../entities/workspace.entity';

/**
 * Writes the columns an edit changed and no others. A whole-row save also puts back
 * whatever the read saw, so an edit that met an ownership handover restored the old
 * `owner_id` (#1877).
 */
export async function saveChangedColumns(
  workspaces: Repository<Workspace>,
  before: Partial<Workspace>,
  after: Workspace,
): Promise<Workspace> {
  const changed = Object.fromEntries(
    Object.entries(after).filter(
      ([column, value]) => !isDeepStrictEqual(value, before[column as keyof Workspace]),
    ),
  );
  if (Object.keys(changed).length > 0) {
    await workspaces.update(after.id, changed);
    // `update` skips the entity's own AfterUpdate hook.
    resetWorkspaceZoneCache();
  }
  // Read again, so the answer names the owner as it is now.
  return (await workspaces.findOne({ where: { id: after.id } })) ?? after;
}
