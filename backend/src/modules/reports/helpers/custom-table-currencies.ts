import type { Repository } from 'typeorm';
import { appDefaultCurrency } from '../../../common/utils/currency.util';
import type { CustomTable } from '../../../entities/custom-table.entity';
import { Workspace } from '../../../entities/workspace.entity';

/*
 * Custom-table rows carry their currency as typed text and have no exchange rate applied, so
 * amounts of different currencies are never added: the figure that would is null.
 */

/** What a row with no currency of its own is in. */
export async function workspaceCurrencyOf(
  repository: Repository<CustomTable>,
  workspaceId: string,
): Promise<string> {
  const workspace = await repository.manager?.findOne(Workspace, {
    where: { id: workspaceId },
    select: { id: true, currency: true },
  });
  return codeOf(workspace?.currency, appDefaultCurrency());
}

export const codeOf = (currency: string | null | undefined, own: string): string =>
  currency?.trim().toUpperCase() || own;

/** The distinct currencies, sorted. More than one means their amounts have no sum. */
export const currenciesOf = (codes: Iterable<string>): string[] => [...new Set(codes)].sort();
