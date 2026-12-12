import { roundToScale } from '../../common/utils/money.util';
import type {
  Metal,
  MetalLot as MetalLotView,
  MetalSale as MetalSaleView,
  MetalTotals as MetalTotalsView,
  MissingRate,
} from '../../contracts';
import { earliestMissing } from '../exchange-rates/missing-days';

const round8 = (value: number) => Math.round(value * 1e8) / 1e8; // not money: fine ounces keep eight decimals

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
/** No rate for what was paid: the metal is still worth what it is worth. */
const UNKNOWN_COST = { cost: null, gain: null, costPerOunce: null };

export function metalTotals(
  lots: MetalLotView[],
  sales: MetalSaleView[],
  discounts: Record<Metal, number>,
  /** The workspace's currency and day: what a figure at today's rate is missing from. */
  as: { currency: string; today: string } = { currency: '', today: '' },
): {
  byMetal: MetalTotalsView[];
  value: number | null;
  cost: number | null;
  gain: number | null;
  dealerValue: number | null;
  unpricedLots: number;
  insured: number | null;
  missing: MissingRate[];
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
      // A cost in a currency with no rate is not a lot with no purchase price.
      if (!costUnrated(lot)) totals.unpricedLots += 1;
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
  const noCost = new Set(lots.filter(costUnrated).map(lot => lot.metal));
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
      .map(({ pricedOunces: _ounces, pricedValue: _value, ...totals }) => ({
        ...totals,
        ...(noCost.has(totals.metal) ? UNKNOWN_COST : {}),
        ...(unratedMetals.has(totals.metal) ? UNKNOWN : {}),
      })),
    ...(unratedMetals.size > 0
      ? UNKNOWN
      : {
          value: roundToScale(lots.reduce((sum, lot) => sum + lot.value, 0)),
          cost,
          gain: roundToScale(priced.reduce((sum, lot) => sum + lot.value, 0) - cost),
          dealerValue: roundToScale(lots.reduce((sum, lot) => sum + lot.dealerValue, 0)),
        }),
    ...(noCost.size > 0 ? { cost: null, gain: null } : {}),
    unpricedLots: lots.filter(lot => !(priced.includes(lot) || costUnrated(lot))).length,
    insured: lots.some(lot => lot.insuredValue != null && lot.insured === null)
      ? null
      : roundToScale(lots.reduce((sum, lot) => sum + (lot.insured ?? 0), 0)),
    missing: metalGaps(lots, sales, as),
  };
}

/** A purchase price was entered and has no rate for its day. */
const costUnrated = (lot: Pick<MetalLotView, 'costTotal' | 'cost'>) =>
  lot.costTotal != null && lot.cost === null;

/** Every currency a lot or a sale could not be converted from, and the day it needs. */
function metalGaps(
  lots: MetalLotView[],
  sales: MetalSaleView[],
  { currency, today }: { currency: string; today: string },
): MissingRate[] {
  const gap = (code: string | null | undefined, firstDay: string) => [
    { currency: (code || currency).toUpperCase(), firstDay },
  ];
  return earliestMissing(
    ...lots.flatMap(lot => [
      lot.noRate ? gap(lot.priceCurrency, today) : [],
      costUnrated(lot) ? gap(lot.costCurrency, lot.acquiredOn ?? today) : [],
      lot.insuredValue != null && lot.insured === null ? gap(lot.insuredCurrency, today) : [],
    ]),
    ...sales.flatMap(sale => [
      sale.proceeds === null ? gap(sale.proceedsCurrency, sale.soldOn) : [],
      sale.costNoRate ? gap(sale.costCurrency, sale.acquiredOn ?? sale.soldOn) : [],
    ]),
  );
}
