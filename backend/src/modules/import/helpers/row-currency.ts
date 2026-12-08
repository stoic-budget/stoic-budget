import { appDefaultCurrency, currencyOrOwn } from '../../../common/utils/currency.util';
import {
  loadCurrency,
  type WorkspaceCurrencySource,
} from '../../../common/utils/workspace-time-zone.util';

/**
 * The currency a statement row is saved in: its own code, else the statement's, else the
 * workspace's. A code that is not a currency stays itself (it has no rate and is shown as such).
 */
export async function rowCurrency(
  workspaces: WorkspaceCurrencySource,
  session: { workspaceId: string; statement?: { currency?: string | null } | null },
  parsed: { currency?: string | null },
): Promise<string> {
  const own = (await loadCurrency(workspaces, session.workspaceId)) ?? appDefaultCurrency();
  return currencyOrOwn(parsed.currency || session.statement?.currency, own);
}
