import { roundToScale } from '../../common/utils/money.util';
import type { CryptoHolding } from './crypto-holdings.service';

/**
 * The portfolio's cost and profit are the sum of the holdings that have a basis.
 * An asset whose purchases are unknown is left out of the cost rather than counted
 * at zero, which would read as pure profit.
 */
export function totalGain(holdings: CryptoHolding[]): {
  cost: number | null;
  unrealized: number | null;
  realized: number | null;
} {
  const withBasis = holdings.filter(holding => holding.cost !== null);
  const realized = holdings.some(holding => holding.realized === null)
    ? null
    : roundToScale(holdings.reduce((sum, holding) => sum + (holding.realized ?? 0), 0));
  if (withBasis.length === 0) {
    return { cost: null, unrealized: null, realized };
  }
  return {
    cost: roundToScale(withBasis.reduce((sum, holding) => sum + (holding.cost ?? 0), 0)),
    // A holding with a cost but no value (no rate) leaves the total unknown, not a smaller sum.
    unrealized: withBasis.some(h => h.unrealized === null)
      ? null
      : roundToScale(withBasis.reduce((sum, h) => sum + (h.unrealized ?? 0), 0)),
    realized,
  };
}
