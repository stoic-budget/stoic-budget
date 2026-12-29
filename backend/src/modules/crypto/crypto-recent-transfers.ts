import type { Repository } from 'typeorm';
import { canReadPrivate } from '../../common/utils/transaction-privacy.util';
import type { CryptoTransaction as CryptoTransactionView } from '../../contracts';
import type { CryptoWallet } from '../../entities/crypto-wallet.entity';
import { type Transaction, TransactionType } from '../../entities/transaction.entity';
import { CHAIN_NAMES, COINGECKO_IDS } from './crypto.constants';

/**
 * SQL that keeps a row of `asset` only where it may count: a chain wallet's token is known by
 * its contract, so a chain row of a ticker outside the built-in list (a spam token calling
 * itself what an exchange coin is called) is left out. Empty for a built-in ticker.
 */
export function chainRowsOfBuiltInsOnly(asset: string, alias: string): string {
  return COINGECKO_IDS[asset]
    ? '1 = 1'
    : `NOT EXISTS (SELECT 1 FROM crypto_wallets w WHERE w.id = ${alias}.crypto_wallet_id AND w.workspace_id = ${alias}.workspace_id AND w.kind = 'onchain')`;
}

/**
 * The most recent booked transfers across the workspace's wallets, newest
 * first, each with the name its counterparty address was given, if any and
 * the viewer may see it. With `asset`, of that coin only.
 */
export async function recentTransfers(
  transactionRepo: Repository<Transaction>,
  walletRepo: Repository<CryptoWallet>,
  {
    workspaceId,
    limit,
    viewer,
    asset,
  }: { workspaceId: string; limit: number; viewer: string | null; asset?: string },
): Promise<CryptoTransactionView[]> {
  const query = transactionRepo
    .createQueryBuilder('t')
    .leftJoinAndSelect('t.payee', 'payee', 'payee.workspace_id = t.workspace_id')
    .where('t.workspace_id = :workspaceId', { workspaceId })
    .andWhere('t.crypto_wallet_id IS NOT NULL');
  if (asset) {
    const ticker = asset.toUpperCase();
    query
      .andWhere('t.crypto_asset = :ticker', { ticker })
      .andWhere(chainRowsOfBuiltInsOnly(ticker, 't'));
  }
  const [transactions, wallets] = await Promise.all([
    query.orderBy('t.transaction_date', 'DESC').addOrderBy('t.id', 'DESC').take(limit).getMany(),
    walletRepo.find({
      where: { workspaceId },
      select: {
        id: true,
        label: true,
        address: true,
        chainId: true,
      },
    }),
  ]);
  const walletById = new Map(wallets.map(wallet => [wallet.id, wallet]));

  return transactions.map(transaction => {
    const wallet = walletById.get(transaction.cryptoWalletId as string);
    return {
      id: transaction.id,
      date: new Date(transaction.transactionDate).toISOString(),
      walletId: transaction.cryptoWalletId as string,
      walletLabel: wallet?.label ?? null,
      walletAddress: wallet?.address ?? null,
      walletChainName: wallet ? (CHAIN_NAMES[wallet.chainId] ?? null) : null,
      direction: transaction.transactionType === TransactionType.INCOME ? 'in' : 'out',
      asset: transaction.cryptoAsset,
      cryptoAmount: transaction.cryptoAmount,
      amount: transaction.amount === null ? null : Number(transaction.amount),
      currency: transaction.currency,
      counterparty: transaction.counterpartyAccount ?? transaction.counterpartyName ?? null,
      // Who a private row went to is its owner's to see.
      addressName: canReadPrivate(transaction, viewer) ? (transaction.payee?.name ?? null) : null,
      txHash: transaction.cryptoTxHash,
    };
  });
}
