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
  for (const row of [...addedRate, ...addedCoin]) {
    if (!row.entry || !isSimpleEarnMove(row.entry)) continue;
    const earlier = otherReading(row);
    rate.delete(earlier);
    coin.delete(earlier);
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

/** The operations `binanceKind` reads as coins going into Simple Earn or out of it. */
const SIMPLE_EARN_MOVE = /^simple earn .*(subscription|redemption)/i;

/** A Binance Simple Earn subscription or redemption: a move since #1928, earnings before it. */
export function isSimpleEarnMove(entry: ExchangeEntry): boolean {
  return entry.kind === 'move' && SIMPLE_EARN_MOVE.test(entry.description);
}

/**
 * The other ref of a Simple Earn subscription or redemption: `…|move|…` now, `…|value|…` in an
 * import before #1928. The leg is part of the ref, so both would be counted. Any other row
 * has the one ref it came with.
 */
function otherReading(row: { ref: string; entry?: ExchangeEntry }): string {
  if (!row.entry || !SIMPLE_EARN_MOVE.test(row.entry.description)) return row.ref;
  return row.ref.replace(
    /\|(move|value)\|(\w+)$/,
    (_, leg: string, side: string) => `|${leg === 'move' ? 'value' : 'move'}|${side}`,
  );
}

/** Takes out the rows stored now, under their own ref or their other reading's (#1928). */
function dropStored(
  waiting: Map<string, { ref: string; entry?: ExchangeEntry }>,
  stored: Set<string>,
) {
  for (const [ref, row] of waiting) {
    if (stored.has(ref) || stored.has(otherReading(row))) {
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

/**
 * Per side, the coins whose rows wait for the person's coin choice (`choose`: tickers no coin
 * is known for) or for a price, each once. A row with no coin only because CoinGecko did not
 * answer waits for a retry, not for the person: "price". Undefined when no row with a side waits.
 */
export function flowsWaiting(
  rows: AwaitingCoinRow[],
  choose: ReadonlySet<string>,
):
  | {
      income: Array<{ asset: string; waitsFor: 'coin' | 'price' }>;
      expense: Array<{ asset: string; waitsFor: 'coin' | 'price' }>;
    }
  | undefined {
  const sides = { income: new Map<string, 'coin' | 'price'>(), expense: new Map() };
  for (const row of rows) {
    if (!row.side) continue;
    // A coin with any row waiting for the choice waits for the choice, whatever its other rows.
    const waitsFor = !row.coinId && choose.has(row.asset) ? 'coin' : 'price';
    if (sides[row.side].get(row.asset) !== 'coin') sides[row.side].set(row.asset, waitsFor);
  }
  if (sides.income.size + sides.expense.size === 0) return undefined;
  const list = (side: Map<string, 'coin' | 'price'>) =>
    [...side.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([asset, waitsFor]) => ({ asset, waitsFor }));
  return { income: list(sides.income), expense: list(sides.expense) };
}
