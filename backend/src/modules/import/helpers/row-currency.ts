import { appDefaultCurrency, currencyOrOwn } from '../../../common/utils/currency.util';
import {
  loadCurrency,
  type WorkspaceCurrencySource,
} from '../../../common/utils/workspace-time-zone.util';

const ownByImport = new WeakMap<object, Promise<string>>();

/**
 * The currency a statement row is saved in: its own code, else the statement's, else the
 * workspace's. A code that is not a currency stays itself (it has no rate and is shown as such).
 * This is a write: the workspace is read from the database once per import, and a failed read
 * fails the import instead of saving a guess.
 */
export async function rowCurrency(
  workspaces: WorkspaceCurrencySource,
  session: { workspaceId: string; statement?: { currency?: string | null } | null },
  parsed: { currency?: string | null },
): Promise<string> {
  let own = ownByImport.get(session);
  if (!own) {
    own = loadCurrency(workspaces, session.workspaceId, true).then(
      code => code ?? appDefaultCurrency(),
    );
    ownByImport.set(session, own);
    own.catch(() => ownByImport.delete(session));
  }
  return currencyOrOwn(parsed.currency || session.statement?.currency, await own);
}
