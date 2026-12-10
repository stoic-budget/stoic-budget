import { roundToScale } from '../../common/utils/money.util';
import type { InvestmentHolding as HoldingView, PriceHealth } from '../../contracts';
import type { InvestmentHolding } from '../../entities';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { convertOrNull } from '../exchange-rates/rate-lookup';
import { readClassification } from './holding-classification';
import { pricedUnits } from './metal-weight.util';

/** What the holding is worth in `to`, or null when no rate is known. */
export async function holdingValueIn(
  holding: InvestmentHolding,
  to: string,
  rates: Pick<ExchangeRatesService, 'getRateOrNull'>,
): Promise<number | null> {
  // A metal lot is priced per fine troy ounce, not per piece.
  const amount = pricedUnits(holding) * Number(holding.price);
  return convertOrNull(rates, amount, holding.priceCurrency, to, holding.workspaceId);
}

/** A holding as the investments page reads it, valued in `currency`. */
export async function holdingView(
  holding: InvestmentHolding,
  currency: string,
  rates: Pick<ExchangeRatesService, 'getRateOrNull'>,
  hasTrades: boolean,
  priceHealth: PriceHealth | null = null,
): Promise<HoldingView> {
  const converted = await holdingValueIn(holding, currency, rates);
  // No rate is no value: 0 here is only a placeholder the screens must not read as money.
  const value = converted ?? 0;
  return {
    id: holding.id,
    symbol: holding.symbol,
    name: holding.name,
    assetClass: holding.assetClass,
    quantity: Number(holding.quantity),
    price: Number(holding.price),
    priceCurrency: holding.priceCurrency,
    priceSource: holding.priceSource,
    pricedAt: holding.pricedAt?.toISOString() ?? null,
    value: roundToScale(value),
    noRate: converted === null,
    hasTrades,
    priceHealth: holding.symbol ? priceHealth : null,
    ...readClassification(holding),
  };
}

/** What an account's holdings are worth together, or null while one of them has no rate. */
export const accountValue = (rows: Array<Pick<HoldingView, 'value' | 'noRate'>>): number | null =>
  rows.some(row => row.noRate) ? null : roundToScale(rows.reduce((sum, row) => sum + row.value, 0));

/** The holdings with no rate, as gaps of `day`: a holding is valued at that day's rate. */
export const unratedHoldingGaps = (
  rows: Array<Pick<HoldingView, 'priceCurrency' | 'noRate'>>,
  day: string,
) => rows.filter(row => row.noRate).map(row => ({ currency: row.priceCurrency, firstDay: day }));
