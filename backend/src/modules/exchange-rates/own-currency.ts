import { appDefaultCurrency, currencyCodeOrDefault } from '../../common/utils/currency.util';
import type { ExchangeRatesService } from './exchange-rates.service';

/**
 * The currency a money row is in: the code it carries, else the workspace's own. The installation
 * default answers only when the workspace's currency cannot be read.
 */
export async function ownCurrency(
  rates: Pick<ExchangeRatesService, 'workspaceCurrency'>,
  workspaceId: string,
  given?: string | null,
): Promise<string> {
  return (
    currencyCodeOrDefault(given, '') ||
    ((await rates.workspaceCurrency(workspaceId)) ?? appDefaultCurrency())
  );
}
