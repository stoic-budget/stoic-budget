import type { Repository } from 'typeorm';
import { currencyCodeOrDefault } from '../../common/utils/currency.util';
import type { Workspace } from '../../entities/workspace.entity';

/** What a row with no currency is in: the workspace's own, the installation default when unread. */
export async function loadWorkspaceCurrency(
  workspaces: Repository<Workspace> | undefined,
  workspaceId: string,
): Promise<string> {
  const workspace = await workspaces
    ?.findOne({ where: { id: workspaceId }, select: { currency: true } })
    .catch(() => null);
  return currencyCodeOrDefault(workspace?.currency);
}
