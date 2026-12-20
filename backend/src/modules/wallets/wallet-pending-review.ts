import type { Repository } from 'typeorm';
import type { Transaction } from '../../entities/transaction.entity';
import type { Wallet } from '../../entities/wallet.entity';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { uncountedUpTo } from './balance-check-queries';

/**
 * Rows of each account still in Review and what they add up to, so the page can say why a
 * balance lags the bank. Counted the way the balance check counts them.
 */
export async function pendingReviewByWallet(
  transactions: Repository<Transaction>,
  exchangeRates: ExchangeRatesService,
  workspaceId: string,
  wallets: Wallet[],
): Promise<Map<string, { count: number; amount: number | null }>> {
  const rows = await transactions
    .createQueryBuilder('transaction')
    .select('transaction.walletId', 'walletId')
    .where('transaction.workspaceId = :workspaceId', { workspaceId })
    .andWhere('transaction.walletId IN (:...walletIds)', {
      walletIds: wallets.map(wallet => wallet.id),
    })
    .andWhere('transaction.isVerified = false')
    // A pending row is not in Review: it waits for the bank.
    .andWhere('transaction.isDuplicate = false AND transaction.isPending = false')
    .groupBy('transaction.walletId')
    .getRawMany<{ walletId: string }>();
  const waiting = new Set(rows.map(row => row.walletId));
  const sums = await Promise.all(
    wallets
      .filter(wallet => waiting.has(wallet.id))
      .map(
        async wallet =>
          [
            wallet.id,
            await uncountedUpTo(
              transactions,
              exchangeRates,
              { workspaceId, wallet, date: '9999-12-31' },
              'in_review',
            ),
          ] as const,
      ),
  );
  return new Map(sums);
}
