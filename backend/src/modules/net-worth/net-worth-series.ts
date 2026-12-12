import type { NetWorthPoint } from '../../contracts';
import { type BalanceAccount, BalanceAccountType } from '../../entities';
import { round2, sumKnown } from './net-worth-math';

/** Each day's two sides and the net; a side with an unknown line is null, and so is the net. */
export function dailyPoints(
  dates: string[],
  leaves: BalanceAccount[],
  valueAt: (accountId: string, code: string, date: string) => number | null,
): NetWorthPoint[] {
  const side = (type: BalanceAccountType, date: string) => {
    const total = sumKnown(
      leaves
        .filter(leaf => leaf.accountType === type)
        .map(leaf => valueAt(leaf.id, leaf.code, date)),
    );
    return total === null ? null : round2(total);
  };
  return dates.map(date => {
    const assets = side(BalanceAccountType.ASSET, date);
    const liabilities = side(BalanceAccountType.LIABILITY, date);
    const value = assets === null || liabilities === null ? null : round2(assets - liabilities);
    return { date, value, assets, liabilities };
  });
}
