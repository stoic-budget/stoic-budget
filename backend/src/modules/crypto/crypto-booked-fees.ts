import { In, IsNull, type Repository } from 'typeorm';
import type { CryptoWallet } from '../../entities/crypto-wallet.entity';
import { type Transaction, TransactionType } from '../../entities/transaction.entity';
import { awaitingTransfer } from './crypto-awaiting-rate';
import { addDecimals, type ChainTransfer, finalizeTransfers } from './crypto-transfer.mapper';

/** The coin a fee was paid in, in one transaction. */
const coinOf = (row: { hash: string; asset: string }): string => `${row.hash}|${row.asset}`;

/**
 * What a sync writes: the finished transfers, less the fees an old row already holds.
 *
 * Before a fee had a row of its own, the native coin that left was one row with the fee
 * added in. A fee row beside such a row would book the fee twice, so when the stored coins
 * are exactly what the chain says was sent plus the fee, no fee row is written. A row
 * written since then holds the amount sent alone, or carries its fee in the fee columns.
 *
 * Read before anything is priced: a fee that will not be written must not wait for a rate.
 */
export async function transfersToBook(
  repo: Repository<Transaction>,
  wallet: CryptoWallet,
  read: ChainTransfer[],
): Promise<ChainTransfer[]> {
  const transfers = finalizeTransfers(read);
  const fees = transfers.filter(transfer => transfer.leg === 'fee');
  if (fees.length === 0) {
    return transfers;
  }
  const rows = await repo.find({
    where: {
      workspaceId: wallet.workspaceId,
      cryptoWalletId: wallet.id,
      cryptoTxHash: In(fees.map(fee => fee.hash)),
      cryptoLeg: 'value',
      transactionType: TransactionType.EXPENSE,
      cryptoFeeAmount: IsNull(),
    },
    select: { id: true, cryptoTxHash: true, cryptoAsset: true, cryptoAmount: true },
  });
  const stored = new Map(
    rows.map(row => [
      coinOf({ hash: row.cryptoTxHash as string, asset: row.cryptoAsset as string }),
      addDecimals(row.cryptoAmount as string, '0'),
    ]),
  );
  const sent = new Map(
    transfers
      .filter(transfer => transfer.leg !== 'fee' && transfer.direction === 'out')
      .map(transfer => [coinOf(transfer), transfer.amount]),
  );
  const booked = new Set(
    fees.filter(
      fee => stored.get(coinOf(fee)) === addDecimals(sent.get(coinOf(fee)) ?? '0', fee.amount),
    ),
  );
  if (booked.size > 0) {
    await stopWaiting(repo, wallet, [...booked]);
  }
  return transfers.filter(transfer => !booked.has(transfer));
}

/** An earlier sync may have left the fee waiting for a rate; nothing would ever clear it. */
async function stopWaiting(
  repo: Repository<Transaction>,
  wallet: CryptoWallet,
  fees: ChainTransfer[],
): Promise<void> {
  await repo.query(
    `UPDATE crypto_wallets
        SET awaiting_rate = (SELECT jsonb_agg(waiting) FROM jsonb_array_elements(awaiting_rate) waiting
                              WHERE waiting ->> 'ref' <> ALL($3::text[]))
      WHERE id = $1 AND workspace_id = $2 AND jsonb_typeof(awaiting_rate) = 'array'`,
    [wallet.id, wallet.workspaceId, fees.map(fee => awaitingTransfer(fee).ref)],
  );
}
