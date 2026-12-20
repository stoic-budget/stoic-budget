import { roundToScale } from '../../common/utils/money.util';
import type { WalletItem, WalletReconciliation } from '../../contracts';
import type { Wallet } from '../../entities/wallet.entity';
import { balanceCheckOf } from './wallet-balance-check';
import type { WalletLedger } from './wallet-ledger';
import { walletStoredFields } from './wallet-stored-fields';

/**
 * One account as the Accounts page reads it. A row in a currency with no rate on its day makes the
 * balance unknown, so there is no balance, nothing to reconcile and no check: never a smaller sum.
 */
export function walletItem(
  wallet: Wallet,
  ledger: WalletLedger | undefined,
  pendingReview: { count: number; amount: number | null },
  reconciliations: Map<string, WalletReconciliation>,
): WalletItem {
  const unknown = (ledger?.unconverted.length ?? 0) > 0;
  return {
    ...walletStoredFields(wallet),
    balance: unknown
      ? null
      : roundToScale((Number(wallet.initialBalance) || 0) + (ledger?.net ?? 0), wallet.currency),
    unconvertedCurrencies: ledger?.unconverted ?? [],
    transactionCount: ledger?.count ?? 0,
    pendingReviewCount: pendingReview.count,
    pendingReviewAmount: pendingReview.amount,
    lastActivityAt: ledger?.lastDate ?? null,
    reconciliation: unknown ? null : (reconciliations.get(wallet.id) ?? null),
    balanceCheck: unknown ? null : balanceCheckOf(wallet, ledger?.days ?? []),
  };
}
