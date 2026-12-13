import type { NetWorthPoint } from '../../contracts';
import { type BalanceAccount, BalanceAccountType } from '../../entities';
import { isoDate, shiftDays } from '../balance/snapshot-series';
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

/**
 * Where the all-time window opens: on the first entered value, or the day
 * before the first row, whichever is earlier. A value is how things stood that
 * day; a row moved them during its day, so the balance it moved is the day
 * before's. Starting on the row's day would leave it out of the change.
 */
export function firstChartDay(
  firstValue: string | null | undefined,
  firstRow: string | null | undefined,
): string | null {
  const days = [
    firstValue ? isoDate(new Date(firstValue)) : null,
    firstRow ? shiftDays(isoDate(new Date(firstRow)), -1) : null,
  ].filter((day): day is string => day !== null);
  return days.sort()[0] ?? null;
}
