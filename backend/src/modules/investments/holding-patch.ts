import { toEnum } from '../../common/effect/to-enum';
import type { UpsertHoldingBody } from '../../contracts';
import {
  InvestmentAssetClass,
  type InvestmentHolding,
  InvestmentPriceSource,
} from '../../entities/investment-holding.entity';
import { setAssetClass } from './holding-classification';
import { normalizeStockSymbol } from './stock-price.service';

/**
 * Applies a PATCH to a holding in memory. Answers whether it now needs a
 * quote: a new ticker and no price typed with it. The old ticker's price,
 * currency and the name taken from it do not stay on the new one (#1373).
 */
export function applyHoldingPatch(holding: InvestmentHolding, dto: UpsertHoldingBody): boolean {
  const before = holding.symbol;
  if (dto.symbol !== undefined) {
    holding.symbol = dto.symbol ? normalizeStockSymbol(dto.symbol) : null;
  }
  const tickerChanged = holding.symbol !== before;
  if (dto.name != null) holding.name = dto.name;
  else if (tickerChanged && holding.symbol && holding.name === before)
    holding.name = holding.symbol;
  // A breakdown belongs to a fund: another class drops it.
  if (dto.assetClass != null) setAssetClass(holding, toEnum(InvestmentAssetClass, dto.assetClass));
  if (dto.quantity != null) holding.quantity = dto.quantity;
  if (dto.price != null) {
    holding.price = dto.price;
    holding.priceSource = InvestmentPriceSource.MANUAL;
    holding.pricedAt = new Date();
  } else if (tickerChanged && holding.priceSource === InvestmentPriceSource.AUTO) {
    // The old ticker's quote: unpriced under a new one until it is quoted, kept by hand without one.
    holding.priceSource = InvestmentPriceSource.MANUAL;
    if (holding.symbol) {
      holding.price = 0;
      holding.pricedAt = null;
    }
  }
  if (dto.priceCurrency != null) holding.priceCurrency = dto.priceCurrency.toUpperCase();
  return tickerChanged && Boolean(holding.symbol) && dto.price == null;
}
