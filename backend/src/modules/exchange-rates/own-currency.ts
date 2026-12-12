import { appDefaultCurrency, currencyOrOwn } from '../../common/utils/currency.util';
import type { ExchangeRatesService } from './exchange-rates.service';

/**
 * The currency a money row is in: the code it carries, else the workspace's own. The installation
 * default answers only when the workspace's currency cannot be read, or a test double has no lookup.
 */
export async function ownCurrency(
  rates: Pick<ExchangeRatesService, 'workspaceCurrency'>,
  workspaceId: string,
  given?: string | null,
  /** A write passes true: a failed read fails it instead of saving a guess. */
  strict = false,
): Promise<string> {
  return (
    currencyOrOwn(given, '') ||
    ((await rates.workspaceCurrency?.(workspaceId, strict)) ?? appDefaultCurrency())
  );
}
