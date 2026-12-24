import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { rateOrNull } from '../exchange-rates/rate-lookup';
import type { CryptoCoinsService } from './crypto-coins.service';
import type { CryptoHolding } from './crypto-holding.types';
import type { CryptoPriceService } from './crypto-price.service';

/**
 * How much the holdings moved since yesterday, in percent. Yesterday's daily price
 * is fetched once and then read from the cache the sync fills. It is converted at
 * today's rate, the same rate the current values use, so the ratio is the price move
 * alone. A price that cannot be fetched right now (rate limit) hides the figure
 * instead of failing the whole summary.
 */
export async function portfolioChangeSinceYesterday(
  deps: { prices: CryptoPriceService; rates: ExchangeRatesService; coins: CryptoCoinsService },
  holdings: CryptoHolding[],
  currency: string,
  workspaceId: string,
): Promise<number | null> {
  if (holdings.length === 0) {
    return null;
  }
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const usdToCurrency = await rateOrNull(deps.rates, 'USD', currency, workspaceId);
  // No rate: no honest change to show, as when a price is missing (#787).
  if (usdToCurrency === null) return null;
  // A page reads this: what the top 250 matches is not saved here.
  const { ids } = await deps.coins.resolve(
    workspaceId,
    holdings.map(holding => holding.asset),
  );

  let now = 0;
  let before = 0;
  for (const holding of holdings) {
    const pastUsd = await deps.prices.getUsdPrice(ids, holding.asset, dayAgo).catch(() => null);
    if (pastUsd === null) {
      return null;
    }
    now += holding.value ?? 0;
    before += Number(holding.amount) * pastUsd * usdToCurrency;
  }
  if (before === 0) {
    return null;
  }
  return Math.round(((now - before) / before) * 10000) / 100;
}
