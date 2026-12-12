import type { MissingRate } from '../../contracts';
import { formatDay } from '../../contracts/money/day';
import type { InvestmentAssetClass, InvestmentHolding } from '../../entities';
import { earliestMissing } from '../exchange-rates/missing-days';

/** Holdings by asset class, and what of them has no rate. */
export interface HoldingsByClass {
  /** In the workspace currency; a class with an unpriced holding is short of it. */
  totals: Map<InvestmentAssetClass, number>;
  /** Per account holding something with no rate, the day it was added: unknown from then on. */
  unratedFrom: Map<string, string>;
  /** The price currencies with no rate, each from the day its first such holding was added. */
  missing: MissingRate[];
}

export async function holdingsByClass(
  holdings: InvestmentHolding[],
  excludedAccountIds: Set<string>,
  view: (holding: InvestmentHolding) => Promise<{ value: number; noRate?: boolean }>,
): Promise<HoldingsByClass> {
  const totals = new Map<InvestmentAssetClass, number>();
  const unratedFrom = new Map<string, string>();
  const missing: MissingRate[] = [];
  for (const holding of holdings) {
    // An account the page is not showing takes its holdings with it.
    if (excludedAccountIds.has(holding.accountId)) continue;
    const { value, noRate } = await view(holding);
    totals.set(holding.assetClass, (totals.get(holding.assetClass) ?? 0) + value);
    if (!noRate) continue;
    const added = formatDay(holding.createdAt);
    missing.push({ currency: holding.priceCurrency, firstDay: added });
    const first = unratedFrom.get(holding.accountId);
    if (first === undefined || added < first) unratedFrom.set(holding.accountId, added);
  }
  return { totals, unratedFrom, missing: earliestMissing(missing) };
}
