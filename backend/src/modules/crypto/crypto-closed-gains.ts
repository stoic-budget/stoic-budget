import { roundToScale } from '../../common/utils/money.util';
import { type AwaitingRow, gaps } from './crypto-awaiting-rate';
import type { AssetBasis } from './crypto-lots';

/**
 * Gains realised on assets no priced holding carries: coins sold to the last
 * unit, and coins still held that no price source knows (#655). A held,
 * priced coin carries its own realised gain, so it is left out here.
 * `closedBasisIncomplete`: one of them had a disposal with no purchase
 * behind it, so its gain is partial.
 */
export function closedGains(
  basis: ReadonlyMap<string, AssetBasis>,
  shown: ReadonlySet<string>,
  waiting: AwaitingRow[] = [],
  waitingCoin: ReadonlyArray<{ asset: string }> = [],
): {
  realizedClosed: number | null;
  closedBasisIncomplete: boolean;
  waiting?: ReturnType<typeof gaps>;
} {
  const closed = [...basis.values()].filter(asset => !shown.has(asset.asset));
  return {
    // Unknown while a row of a coin no holding shows waits for a rate or a price.
    realizedClosed: [...waiting, ...waitingCoin].some(row => !shown.has(row.asset))
      ? null
      : roundToScale(closed.reduce((sum, asset) => sum + (asset.realized ?? 0), 0)),
    closedBasisIncomplete: closed.some(asset => asset.incomplete && asset.realized !== 0),
    // The currencies and first days the waiting rows lack, for the page to name.
    ...(waiting.length > 0 ? { waiting: gaps(waiting) } : {}),
  };
}
