import { roundToScale } from '../../common/utils/money.util';
import type { AssetBasis } from './crypto-lots';

/** The cost side of one holding, as the crypto page and the returns page read it. */
export interface HoldingGain {
  avgCost: number | null;
  cost: number | null;
  unrealized: number | null;
  unrealizedPercent: number | null;
  realized: number;
  basisIncomplete: boolean;
}

/**
 * Lots may fall this far short of the balance and still count as covering it:
 * float noise and the odd unrecorded network fee, not coins without a purchase.
 */
const COVER_TOLERANCE = 0.001;

/**
 * The cost side of a holding. It is measured against the amount the chain
 * reports, not the amount the lots add up to: the chain is the truth about how
 * much is held, the lots are only the truth about what it cost.
 *
 * When the lots cover fewer coins than the chain holds — coins that arrived
 * before the history we read, or on a day no price is served for (#692) — the
 * average of the known lots is not the price of the others. Applying it to the
 * whole balance made 10 ETH bought at 1,500 look bought at 3,000; the cost and
 * the gain are left unknown and the holding says its basis is incomplete.
 */
export function holdingGain(
  basis: AssetBasis | undefined,
  amount: number,
  value: number | null,
): HoldingGain {
  const avgCost = basis?.avgCost ?? null;
  const realized = basis?.realized ?? 0;
  const covered = basis !== undefined && basis.quantity >= amount * (1 - COVER_TOLERANCE);
  if (avgCost === null || !covered) {
    return {
      avgCost: avgCost === null ? null : roundPrice(avgCost),
      cost: null,
      unrealized: null,
      unrealizedPercent: null,
      realized,
      basisIncomplete: true,
    };
  }
  const exactCost = avgCost * amount;
  const cost = roundToScale(exactCost);
  return {
    avgCost: roundPrice(avgCost),
    cost,
    unrealized: value === null ? null : roundToScale(value - cost),
    // From the unrounded figures: on a few dollars, dividing two cent-rounded
    // numbers moved ETH's +24.0% to +23.6%.
    unrealizedPercent:
      value !== null && exactCost > 0
        ? roundToScale(((value - exactCost) / exactCost) * 100)
        : null,
    realized,
    basisIncomplete: basis.incomplete,
  };
}

/**
 * A unit price kept to six decimals: cents hide what matters for a stablecoin
 * ($0.9991, not $1.00) or a coin worth a fraction of a cent. Below a tenth of a
 * cent, where six decimals leave one or two digits, five digits are kept.
 */
// not money: a coin's unit price keeps six decimals
export const roundPrice = (value: number): number =>
  Math.abs(value) < 0.001 ? Number(value.toPrecision(5)) : Math.round(value * 1e6) / 1e6;
