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
 * and then miss the rate of its day. An exchange file's row is the same row whatever leg
 * or coin it was read as before (`rowKey`), so the newer reading replaces the older.
 */
export async function stillWaiting(
  transactions: Repository<Transaction>,
  wallet: Pick<CryptoWallet, 'id' | 'workspaceId' | 'awaitingRate' | 'awaitingCoin'>,
  addedRate: AwaitingRow[],
  addedCoin: AwaitingCoinRow[],
): Promise<{ awaitingRate: AwaitingRow[] | null; awaitingCoin: AwaitingCoinRow[] | null }> {
  const added = new Set([...addedRate, ...addedCoin].map(row => rowKey(row.ref)));
  const kept = <T extends { ref: string }>(rows: T[] | null | undefined, fresh: T[]) => [
    ...(rows ?? []).filter(row => !added.has(rowKey(row.ref))),
    ...fresh,
  ];
  let rate = kept(wallet.awaitingRate, addedRate);
  let coin = kept(wallet.awaitingCoin, addedCoin);
  if (rate.length + coin.length > 0) {
    const rows: Array<{ ref: string }> = await transactions.query(
      `SELECT concat_ws('|', crypto_tx_hash, crypto_asset, crypto_leg, transaction_type) AS ref
         FROM transactions WHERE workspace_id = $1 AND crypto_wallet_id = $2`,
      [wallet.workspaceId, wallet.id],
    );
    const stored = new Set(rows.map(row => rowKey(row.ref)));
    rate = rate.filter(row => !stored.has(rowKey(row.ref)));
    coin = coin.filter(row => !stored.has(rowKey(row.ref)));
  }
  return {
    awaitingRate: rate.length > 0 ? rate : null,
    awaitingCoin: coin.length > 0 ? coin : null,
  };
}

/**
 * Which movement a `hash|asset|leg|side` ref is. A file row's hash names it alone, with its
 * side (#1928: a leg read differently is not a second row); a chain transaction's hash
 * covers several rows, told apart by coin and leg.
 */
function rowKey(ref: string): string {
  if (!ref.startsWith('csv:')) return ref;
  const [hash, , , side] = ref.split('|');
  return `${hash}|${side}`;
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
