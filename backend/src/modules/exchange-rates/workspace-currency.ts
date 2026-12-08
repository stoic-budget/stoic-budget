import type { Repository } from 'typeorm';
import { currencyCodeOrDefault } from '../../common/utils/currency.util';
import type { Workspace } from '../../entities/workspace.entity';

/**
 * What a row with no currency is in: the workspace's own, or null when it cannot be read (the
 * caller then decides, usually the currency the screen converts to).
 */
export async function loadWorkspaceCurrency(
  workspaces: Repository<Workspace> | undefined,
  workspaceId: string,
  /** A write must not guess: a failed read throws instead of reading as "no currency". */
  strict = false,
): Promise<string | null> {
  const workspace = await workspaces
    ?.findOne({ where: { id: workspaceId }, select: { currency: true } })
    .catch(error => {
      if (strict) throw error;
      return null;
    });
  const code = currencyCodeOrDefault(workspace?.currency, '');
  return code || null;
}
