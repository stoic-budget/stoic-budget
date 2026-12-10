import type { MissingRate } from '../../contracts';
import { formatDay } from '../../contracts/money/day';
import type { InvestmentHolding } from '../../entities/investment-holding.entity';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { earliestMissing } from '../exchange-rates/missing-days';
import { holdingValueIn } from './holding-value';

/**
 * Accounts holding, by `date`, something with no rate to `currency`: their stored balance leaves it
 * out, so it is not what they are worth. A holding with no price is worth nothing yet, not unrated.
 */
export async function unratedHoldingAccounts(
  holdings: InvestmentHolding[],
  currency: string,
  date: string,
  rates: Pick<ExchangeRatesService, 'getRateOrNull'>,
): Promise<{ accountIds: Set<string>; missing: MissingRate[] }> {
  const accountIds = new Set<string>();
  const missing: MissingRate[] = [];
  for (const holding of holdings) {
    const added = formatDay(holding.createdAt);
    if (added > date || (await holdingValueIn(holding, currency, rates)) !== null) continue;
    accountIds.add(holding.accountId);
    missing.push({ currency: holding.priceCurrency, firstDay: added });
  }
  return { accountIds, missing: earliestMissing(missing) };
}
