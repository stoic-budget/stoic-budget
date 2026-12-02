import { randomUUID } from 'node:crypto';
import { In, IsNull, type Repository } from 'typeorm';
import type { CryptoWallet } from '../../entities/crypto-wallet.entity';
import {
  type Transaction,
  TransactionType,
  TransferPairKind,
  TransferPairSource,
} from '../../entities/transaction.entity';

/**
 * Links the two legs of a swap, so the asset that left and the asset that
 * arrived cancel out of income and spending the same way a transfer between two
 * of the user's accounts does. Only a clean one-in-one-out swap is linked: a
 * multi-leg transaction is left alone rather than guessed at.
 */
export async function pairTradeLegs(
  repo: Repository<Transaction>,
  wallet: CryptoWallet,
  hashes: string[],
): Promise<void> {
  if (hashes.length === 0) {
    return;
  }
  const legs = await repo.find({
    where: {
      workspaceId: wallet.workspaceId,
      cryptoWalletId: wallet.id,
      cryptoTxHash: In(hashes),
      cryptoLeg: 'value',
      transferPairId: IsNull(),
    },
    select: {
      id: true,
      cryptoTxHash: true,
      transactionType: true,
    },
  });

  const byHash = new Map<string, Transaction[]>();
  for (const leg of legs) {
    const hash = leg.cryptoTxHash as string;
    byHash.set(hash, [...(byHash.get(hash) ?? []), leg]);
  }

  for (const group of byHash.values()) {
    const incoming = group.filter(leg => leg.transactionType === TransactionType.INCOME);
    const outgoing = group.filter(leg => leg.transactionType === TransactionType.EXPENSE);
    if (incoming.length !== 1 || outgoing.length !== 1) {
      continue;
    }
    await repo.update(
      { id: In([incoming[0].id, outgoing[0].id]), transferPairId: IsNull() },
      {
        transferPairId: randomUUID(),
        transferPairSource: TransferPairSource.AUTO,
        transferPairKind: TransferPairKind.TRANSFER,
      },
    );
  }
}
