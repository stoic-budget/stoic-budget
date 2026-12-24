import type { Repository } from 'typeorm';
import type { CryptoWallet } from '../../entities/crypto-wallet.entity';
import type { Transaction } from '../../entities/transaction.entity';
import type { AwaitingRow } from './crypto-awaiting-rate';
import type { ExchangeEntry } from './crypto-exchange-csv';

/**
 * An imported row that is not stored because its coin is not known yet (no coin for
 * the ticker, or several, until the user picks one) or its price could not be
 * fetched (a rate limit, a day not priced yet). It is kept with the wallet, counted
 * in its balances and booked by a later retry: the file it came from is gone.
 */
export interface AwaitingCoinRow {
  /** The row it will be stored as: `hash|asset|leg|side`. */
  ref: string;
  asset: string;
  /** `YYYY-MM-DD`. */
  day: string;
  /** Null for a movement that is neither income nor spending. */
  side: 'income' | 'expense' | null;
  /** The coin it was looked up as; absent while no coin is known for its ticker. */
  coinId?: string;
  entry: ExchangeEntry;
}

/**
 * What waits after a write: the earlier and the new rows of both lists, less those now
 * stored. A row added to one list leaves the other: a retry can find the coin of a row
 * and then miss the rate of its day.
 */
export async function stillWaiting(
  transactions: Repository<Transaction>,
  wallet: Pick<CryptoWallet, 'id' | 'workspaceId' | 'awaitingRate' | 'awaitingCoin'>,
  addedRate: AwaitingRow[],
  addedCoin: AwaitingCoinRow[],
): Promise<{ awaitingRate: AwaitingRow[] | null; awaitingCoin: AwaitingCoinRow[] | null }> {
  const rate = new Map([...(wallet.awaitingRate ?? []), ...addedRate].map(row => [row.ref, row]));
  const coin = new Map([...(wallet.awaitingCoin ?? []), ...addedCoin].map(row => [row.ref, row]));
  for (const row of addedRate) coin.delete(row.ref);
  for (const row of addedCoin) rate.delete(row.ref);
  if (rate.size + coin.size > 0) {
    const stored: Array<{ ref: string }> = await transactions.query(
      `SELECT concat_ws('|', crypto_tx_hash, crypto_asset, crypto_leg, transaction_type) AS ref
         FROM transactions WHERE workspace_id = $1 AND crypto_wallet_id = $2`,
      [wallet.workspaceId, wallet.id],
    );
    for (const { ref } of stored) {
      rate.delete(ref);
      coin.delete(ref);
    }
  }
  return {
    awaitingRate: rate.size > 0 ? [...rate.values()] : null,
    awaitingCoin: coin.size > 0 ? [...coin.values()] : null,
  };
}

/** The rows of every wallet of the workspace that wait for a coin or its price. */
export function awaitingCoinRows(
  wallets: Array<Pick<CryptoWallet, 'awaitingCoin'>>,
): AwaitingCoinRow[] {
  return wallets.flatMap(wallet => wallet.awaitingCoin ?? []);
}
