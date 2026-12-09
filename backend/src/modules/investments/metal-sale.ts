import { BadRequestException } from '@nestjs/common';
import { appError } from '../../common/errors/app-error';
import type { SellMetalLotBody } from '../../contracts';
import { formatDay } from '../../contracts/money/day';
import type { InvestmentHolding, InvestmentMetal } from '../../entities/investment-holding.entity';
import type { MetalSale } from '../../entities/metal-sale.entity';
import { fineTroyOunces } from './metal-weight.util';

/**
 * What selling pieces of a lot records and leaves behind. The sold pieces take
 * their share of the lot's cost with them, so the rest keeps the same cost per
 * ounce. Refuses a sale of no pieces or of more than the lot holds.
 */
export function splitLotForSale(
  lot: InvestmentHolding,
  dto: SellMetalLotBody,
  currency: string,
  /** The workspace's day, for a sale with no date of its own. */
  today: string,
): { sale: Partial<MetalSale>; remaining: number; remainingCost: number | null } {
  const held = Number(lot.quantity);
  const pieces = dto.quantity ?? held;
  if (!(pieces > 0)) throw new BadRequestException(appError('METALS_SALE_PIECES_REQUIRED'));
  if (pieces > held) throw new BadRequestException(appError('METALS_SALE_EXCEEDS_LOT'));
  const share = pieces / held;
  const costTotal = lot.costTotal === null ? null : Number(lot.costTotal);
  const costBasis = costTotal === null ? null : round6(costTotal * share);
  return {
    sale: {
      workspaceId: lot.workspaceId,
      lotId: lot.id,
      metal: lot.metal as InvestmentMetal,
      lotName: lot.name,
      quantity: pieces,
      fineOunces: round8(fineTroyOunces(lot) * share),
      proceeds: dto.proceeds ?? 0,
      proceedsCurrency: (dto.proceedsCurrency ?? currency).toUpperCase(),
      costBasis,
      costCurrency: lot.costCurrency,
      soldOn: dto.soldOn ? dto.soldOn.slice(0, 10) : today,
      // Copied, not referenced: selling the last piece deletes the lot.
      acquiredOn: lot.acquiredOn ? String(lot.acquiredOn).slice(0, 10) : null,
      counterparty: dto.counterparty ?? null,
      ownerUserId: lot.ownerUserId,
    },
    remaining: round8(held - pieces),
    remainingCost: costTotal === null || costBasis === null ? null : round6(costTotal - costBasis),
  };
}

// not money: a cost share keeps six decimals so a part sale leaves no cent behind
function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

// not money: fine ounces keep eight decimals
export function round8(value: number): number {
  return Math.round(value * 1e8) / 1e8;
}

/** The same day a year on; 29 February lands on 1 March, as the calendar does. */
export function oneYearOn(date: string): string {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  parsed.setUTCFullYear(parsed.getUTCFullYear() + 1);
  return formatDay(parsed);
}
