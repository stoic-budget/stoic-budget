import type { CryptoDisposal } from '../hooks/useCrypto';

/** Below a cent the sum reads as $0.00, and a $0.00 is neither a gain nor a loss. */
export const isZeroMoney = (value: number): boolean => Math.abs(value) < 0.005;

/**
 * Dust with no purchase behind it: nothing covered was sold and the covered
 * proceeds round to nothing. Real, but noise next to the sales that count.
 */
export const isUncoveredDust = (disposal: CryptoDisposal): boolean =>
  disposal.amount === 0 && disposal.proceeds !== null && isZeroMoney(disposal.proceeds);

type GainGroup = {
  key: string;
  date: string;
  asset: string;
  lots: CryptoDisposal[];
  amount: number;
  /** Null while a lot's figure waits for an exchange rate: the rest added up is not the sum. */
  proceeds: number | null;
  cost: number | null;
  gain: number | null;
  /** A sale in it has no price for its day: its figures are not finished. */
  proceedsUnknown: boolean;
};

const add = (sum: number | null, value: number | null): number | null =>
  sum === null || value === null ? null : sum + value;

/** One sale day of one coin, however many purchase lots it consumed. */
export function groupDisposals(disposals: readonly CryptoDisposal[]): GainGroup[] {
  const groups = new Map<string, GainGroup>();
  for (const disposal of disposals) {
    const key = `${disposal.date}|${disposal.asset}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        date: disposal.date,
        asset: disposal.asset,
        lots: [],
        amount: 0,
        proceeds: 0,
        cost: 0,
        gain: 0,
        proceedsUnknown: false,
      };
      groups.set(key, group);
    }
    group.lots.push(disposal);
    group.amount += disposal.amount;
    group.proceeds = add(group.proceeds, disposal.proceeds);
    group.cost = add(group.cost, disposal.cost);
    group.gain = add(group.gain, disposal.gain);
    group.proceedsUnknown ||= disposal.proceedsUnknown === true;
  }
  return [...groups.values()];
}
