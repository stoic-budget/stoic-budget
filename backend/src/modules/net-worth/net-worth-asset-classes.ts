import type { NetWorthClassificationItem } from '../../contracts';
import { type BalanceAccount, BalanceAccountKind, BalanceAccountType } from '../../entities';
import { CASH_ACCOUNT_CODE } from '../balance/balance.service';
import { round2 } from './net-worth-math';

/**
 * Assets by class: investment holdings by their own class, the crypto account
 * as crypto, the cash line as cash, everything else on the sheet as "other".
 * The investment accounts' own snapshot lines are left out so their holdings
 * are not counted twice. Only called when every asset is known.
 */
export function buildAssetClasses(
  holdings: Map<string, number>,
  leaves: BalanceAccount[],
  valueAt: (accountId: string, code: string, date: string) => number | null,
  to: string,
  assetsTotal: number,
): NetWorthClassificationItem[] {
  const totals = new Map<string, number>();
  const add = (key: string, amount: number) => totals.set(key, (totals.get(key) ?? 0) + amount);
  for (const [assetClass, amount] of holdings) {
    add(assetClass, amount);
  }
  for (const leaf of leaves) {
    if (leaf.accountType !== BalanceAccountType.ASSET) continue;
    // The crypto line is one account holding many coins; its class is known
    // without asking the investments table, which no longer keeps crypto.
    if (leaf.accountKind === BalanceAccountKind.CRYPTO) {
      add('crypto', valueAt(leaf.id, leaf.code, to) ?? 0);
      continue;
    }
    if (leaf.accountKind) continue;
    const amount = valueAt(leaf.id, leaf.code, to) ?? 0;
    if (amount === 0) continue;
    add(leaf.code === CASH_ACCOUNT_CODE ? 'cash' : 'other', amount);
  }
  return [...totals.entries()]
    .map(([key, amount]) => ({
      key,
      amount: round2(amount),
      percent: assetsTotal > 0 ? round2((amount / assetsTotal) * 100) : 0,
    }))
    .filter(item => item.amount !== 0)
    .sort((a, b) => b.amount - a.amount);
}
