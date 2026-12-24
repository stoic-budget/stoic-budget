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
  // The earlier reading of an added Simple Earn move waits no more: it is the same row.
  for (const ref of [...addedRate, ...addedCoin].flatMap(earlierEarnRef)) {
    rate.delete(ref);
    coin.delete(ref);
  }
  if (rate.size + coin.size > 0) {
    const rows: Array<{ ref: string }> = await transactions.query(
      `SELECT concat_ws('|', crypto_tx_hash, crypto_asset, crypto_leg, transaction_type) AS ref
         FROM transactions WHERE workspace_id = $1 AND crypto_wallet_id = $2`,
      [wallet.workspaceId, wallet.id],
    );
    const stored = new Set(rows.map(row => row.ref));
    dropStored(rate, stored);
    dropStored(coin, stored);
  }
  return {
    awaitingRate: rate.size > 0 ? [...rate.values()] : null,
    awaitingCoin: coin.size > 0 ? [...coin.values()] : null,
  };
}

/** A Binance Simple Earn subscription or redemption: a move since #1928, earnings before it. */
export function isSimpleEarnMove(entry: ExchangeEntry): boolean {
  return entry.kind === 'move' && /^simple earn /i.test(entry.description);
}

/**
 * The ref an import before #1928 kept a Simple Earn move under, as earnings (`…|value|…`):
 * the leg is part of the ref, so that row and the move would each be counted.
 */
function earlierEarnRef(row: { ref: string; entry?: ExchangeEntry }): string[] {
  return row.entry && isSimpleEarnMove(row.entry)
    ? [row.ref.replace(/\|move\|(\w+)$/, '|value|$1')]
    : [];
}

/** Takes out the rows stored now, under their own ref or the one an import before #1928 used. */
function dropStored(
  waiting: Map<string, { ref: string; entry?: ExchangeEntry }>,
  stored: Set<string>,
) {
  for (const [ref, row] of waiting) {
    if ([ref, ...earlierEarnRef(row)].some(one => stored.has(one))) {
      waiting.delete(ref);
    }
  }
}

/** The rows of every wallet of the workspace that wait for a coin or its price. */
export function awaitingCoinRows(
  wallets: Array<Pick<CryptoWallet, 'awaitingCoin'>>,
): AwaitingCoinRow[] {
  return wallets.flatMap(wallet => wallet.awaitingCoin ?? []);
}
