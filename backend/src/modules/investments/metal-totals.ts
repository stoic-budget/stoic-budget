import { roundToScale } from '../../common/utils/money.util';
import type {
  Metal,
  MetalLot as MetalLotView,
  MetalSale as MetalSaleView,
  MetalTotals as MetalTotalsView,
} from '../../contracts';

const round8 = (value: number) => Math.round(value * 1e8) / 1e8; // not money

/**
 * What the lots add up to, per metal and in all. A lot without a purchase
 * price counts in the value but not in the gain or the cost per ounce (#655):
 * counted at a zero cost, its whole value would show as profit. How many were
 * left out is said, so the page can say so.
 */
/**
 * What the sales realized in all; unknown while a sale's proceeds or its entered cost have no rate,
 * never the rest added up. A sale whose cost was never entered is left out, as before.
 */
export function realizedOf(
  sales: Array<{ realized: number | null; proceeds: number | null; costNoRate?: boolean }>,
): number | null {
  return sales.some(sale => sale.proceeds === null || sale.costNoRate)
    ? null
    : roundToScale(sales.reduce((sum, sale) => sum + (sale.realized ?? 0), 0));
}

/** A metal while its lots are added up: every figure still a number. */
type Running = Omit<MetalTotalsView, 'value' | 'cost' | 'gain' | 'dealerValue'> &
  Record<'value' | 'cost' | 'gain' | 'dealerValue' | 'pricedOunces' | 'pricedValue', number>;

/** No rate for a lot: its metal's money figures, and the total's, are unknown. */
const UNKNOWN = { value: null, cost: null, gain: null, dealerValue: null };

export function metalTotals(
  lots: MetalLotView[],
  sales: MetalSaleView[],
  discounts: Record<Metal, number>,
): {
  byMetal: MetalTotalsView[];
  value: number | null;
  cost: number | null;
  gain: number | null;
  dealerValue: number | null;
  unpricedLots: number;
} {
  const byMetal = new Map<Metal, Running>();
  const totalsFor = (metal: Metal) => {
    const existing = byMetal.get(metal);
    if (existing) return existing;
    const created = {
      metal,
      fineOunces: 0,
      price: 0,
      pricedAt: null as string | null,
      value: 0,
      cost: 0,
      gain: 0,
      costPerOunce: null as number | null,
      unpricedLots: 0,
      dealerValue: 0,
      dealerDiscount: discounts[metal],
      realized: 0 as number | null,
      pricedOunces: 0,
      pricedValue: 0,
    };
    byMetal.set(metal, created);
    return created;
  };

  for (const lot of lots) {
    const totals = totalsFor(lot.metal);
    totals.fineOunces = round8(totals.fineOunces + lot.fineOunces);
    totals.value = roundToScale(totals.value + lot.value);
    totals.dealerValue = roundToScale(totals.dealerValue + lot.dealerValue);
    if (lot.cost === null || lot.noRate) {
      totals.unpricedLots += 1;
    } else {
      totals.cost = roundToScale(totals.cost + lot.cost);
      totals.pricedOunces = round8(totals.pricedOunces + lot.fineOunces);
      totals.pricedValue = roundToScale(totals.pricedValue + lot.value);
    }
    totals.gain = roundToScale(totals.pricedValue - totals.cost);
    totals.price = lot.price;
    // The oldest quote wins: a total is only as fresh as its stalest lot.
    // ISO timestamps order the same way as the instants they name.
    if (lot.pricedAt && (!totals.pricedAt || lot.pricedAt < totals.pricedAt)) {
      totals.pricedAt = lot.pricedAt;
    }
  }
  const unratedMetals = new Set(lots.filter(lot => lot.noRate).map(lot => lot.metal));
  for (const totals of byMetal.values()) {
    totals.costPerOunce =
      totals.pricedOunces > 0 && totals.cost > 0
        ? roundToScale(totals.cost / totals.pricedOunces)
        : null;
  }
  for (const sale of sales) {
    const totals = totalsFor(sale.metal);
    // A sale with no rate (or no cost) leaves the result unknown, never a smaller sum.
    totals.realized =
      totals.realized === null || sale.proceeds === null || sale.costNoRate
        ? null
        : roundToScale(totals.realized + (sale.realized ?? 0));
  }

  // A lot with no rate has no value to set against its cost, as one with no cost has no cost.
  const priced = lots.filter(lot => lot.cost !== null && !lot.noRate);
  const cost = roundToScale(priced.reduce((sum, lot) => sum + (lot.cost ?? 0), 0));
  return {
    byMetal: [...byMetal.values()]
      .sort((a, b) => b.value - a.value)
      .map(({ pricedOunces: _ounces, pricedValue: _value, ...totals }) =>
        unratedMetals.has(totals.metal) ? { ...totals, ...UNKNOWN } : totals,
      ),
    ...(unratedMetals.size > 0
      ? UNKNOWN
      : {
          value: roundToScale(lots.reduce((sum, lot) => sum + lot.value, 0)),
          cost,
          gain: roundToScale(priced.reduce((sum, lot) => sum + lot.value, 0) - cost),
          dealerValue: roundToScale(lots.reduce((sum, lot) => sum + lot.dealerValue, 0)),
        }),
    unpricedLots: lots.length - priced.length,
  };
}
