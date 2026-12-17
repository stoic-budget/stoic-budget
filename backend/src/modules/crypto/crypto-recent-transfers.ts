import type { Repository } from 'typeorm';
import type { CryptoTransaction as CryptoTransactionView } from '../../contracts';
import type { CryptoWallet } from '../../entities/crypto-wallet.entity';
import { type Transaction, TransactionType } from '../../entities/transaction.entity';
import { CHAIN_NAMES } from './crypto.constants';

/**
 * The most recent booked transfers across the workspace's wallets, newest
 * first, each with the name its counterparty address was given, if any.
 */
export async function recentTransfers(
  transactionRepo: Repository<Transaction>,
  walletRepo: Repository<CryptoWallet>,
  workspaceId: string,
  limit: number,
): Promise<CryptoTransactionView[]> {
  const [transactions, wallets] = await Promise.all([
    transactionRepo
      .createQueryBuilder('t')
      .leftJoinAndSelect('t.payee', 'payee', 'payee.workspace_id = t.workspace_id')
      .where('t.workspace_id = :workspaceId', { workspaceId })
      .andWhere('t.crypto_wallet_id IS NOT NULL')
      .orderBy('t.transaction_date', 'DESC')
      .addOrderBy('t.id', 'DESC')
      .take(limit)
      .getMany(),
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
      addressName: transaction.payee?.name ?? null,
      txHash: transaction.cryptoTxHash,
    };
  });
}
