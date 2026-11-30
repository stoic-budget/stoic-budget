import { BadRequestException } from '@nestjs/common';
import { toEnum } from '../../common/effect/to-enum';
import { appError } from '../../common/errors/app-error';
import type { UpsertMetalLotBody } from '../../contracts';
import {
  type InvestmentHolding,
  InvestmentMetal,
  InvestmentPriceSource,
  MetalWeightUnit,
} from '../../entities/investment-holding.entity';

/**
 * Applies the fields of an edit that need nothing but the lot and the
 * workspace currency. The owner and the receipt are looked up by the caller.
 * Answers whether the lot needs a fresh spot quote: a different metal or
 * currency makes the old one meaningless, unless the edit names a price.
 */
export function applyLotEdit(
  lot: InvestmentHolding,
  dto: UpsertMetalLotBody,
  currency: string,
): boolean {
  if (dto.metal !== undefined) lot.metal = toEnum(InvestmentMetal, dto.metal);
  if (dto.name != null) lot.name = dto.name;
  if (dto.quantity != null) {
    if (dto.quantity <= 0) throw new BadRequestException(appError('METALS_LOT_PIECES_REQUIRED'));
    lot.quantity = dto.quantity;
  }
  if (dto.unitWeight != null) {
    if (dto.unitWeight <= 0) throw new BadRequestException(appError('METALS_WEIGHT_REQUIRED'));
    lot.unitWeight = dto.unitWeight;
  }
  if (dto.weightUnit !== undefined) lot.weightUnit = toEnum(MetalWeightUnit, dto.weightUnit);
  if (dto.purity !== undefined) lot.purity = dto.purity;
  if (dto.acquiredOn != null) lot.acquiredOn = dto.acquiredOn.slice(0, 10);
  if (dto.costTotal !== undefined) {
    lot.costTotal = dto.costTotal;
    lot.costCurrency = (dto.costCurrency ?? lot.costCurrency ?? currency).toUpperCase();
  } else if (dto.costCurrency != null) {
    lot.costCurrency = dto.costCurrency.toUpperCase();
  }
  if (dto.counterparty !== undefined) lot.counterparty = dto.counterparty;
  if (dto.storageLocation !== undefined) lot.storageLocation = dto.storageLocation || null;
  if (dto.insuredValue !== undefined) {
    lot.insuredValue = dto.insuredValue;
    lot.insuredCurrency = (dto.insuredCurrency ?? lot.insuredCurrency ?? currency).toUpperCase();
  } else if (dto.insuredCurrency != null) {
    lot.insuredCurrency = dto.insuredCurrency.toUpperCase();
  }
  if (dto.priceCurrency != null) lot.priceCurrency = dto.priceCurrency.toUpperCase();
  if (dto.price != null) {
    lot.price = dto.price;
    lot.priceSource = InvestmentPriceSource.MANUAL;
    lot.pricedAt = new Date();
    return false;
  }
  return dto.metal !== undefined || dto.priceCurrency !== undefined;
}

type SpotQuote = { rate: number; rateDate: string };

/** The metal and currency an edit will leave the lot in, to quote before the lock. */
export function spotTarget(
  lot: InvestmentHolding,
  dto: UpsertMetalLotBody,
): { metal: InvestmentMetal; currency: string } | null {
  const metal = dto.metal === undefined ? lot.metal : toEnum(InvestmentMetal, dto.metal);
  if (!metal) return null;
  return { metal, currency: (dto.priceCurrency ?? lot.priceCurrency).toUpperCase() };
}

/** Prices the lot at a spot quote; a missing or zero quote leaves it as it was. */
export function assignSpot(lot: InvestmentHolding, quote: SpotQuote | null): boolean {
  if (!(quote && quote.rate > 0)) return false;
  lot.price = quote.rate;
  lot.priceSource = InvestmentPriceSource.AUTO;
  lot.pricedAt = new Date(`${quote.rateDate}T00:00:00.000Z`);
  return true;
}

/**
 * Prices the lot at a quote fetched before its lock. A lot whose metal or
 * currency changed meanwhile keeps its old price rather than a wrong one.
 */
export function assignQuotedSpot(
  lot: InvestmentHolding,
  spot: { metal: InvestmentMetal; currency: string; quote: SpotQuote | null } | null,
): void {
  if (spot?.metal === lot.metal && spot.currency === lot.priceCurrency) assignSpot(lot, spot.quote);
}
