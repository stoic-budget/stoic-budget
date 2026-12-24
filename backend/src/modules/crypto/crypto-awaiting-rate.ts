import type { Repository } from 'typeorm';
import type { MissingRate } from '../../contracts';
import { formatDay } from '../../contracts/money/day';
import { CryptoWallet } from '../../entities/crypto-wallet.entity';
import { Transaction } from '../../entities/transaction.entity';
import { type AwaitingCoinRow, flowsWaiting, stillWaiting } from './crypto-awaiting-coin';
import type { CryptoCoinsService } from './crypto-coins.service';
import type { ExchangeEntry } from './crypto-exchange-csv';
import type { ChainTransfer } from './crypto-transfer.mapper';

/**
 * Movements read from a chain or a file that are not stored because no exchange rate reaches
 * their day. Every figure they would be part of is unknown, not smaller, until they are stored.
 */
export interface AwaitingRow {
  /** The row it will be stored as: `hash|asset|leg|side`. */
  ref: string;
  asset: string;
  currency: string;
  /** `YYYY-MM-DD`. */
  day: string;
  /** Null for a movement that is neither income nor spending. */
  side: 'income' | 'expense' | null;
  /** An imported row, kept to be booked once the rate is there: its file is not. */
  entry?: ExchangeEntry;
}

export function awaitingRef(
  hash: string,
  asset: string,
  leg: string,
  type: 'income' | 'expense',
): string {
  return `${hash}|${asset}|${leg}|${type}`;
}

export function awaitingTransfer(transfer: ChainTransfer): AwaitingRow {
  const type = transfer.direction === 'in' ? 'income' : 'expense';
  return {
    ref: awaitingRef(transfer.hash, transfer.asset, transfer.leg ?? 'value', type),
    asset: transfer.asset,
    // The one rate every coin price is turned by.
    currency: 'USD',
    day: formatDay(new Date(transfer.timestamp * 1000)),
    side: transfer.isTrade ? null : type,
  };
}

/**
 * Merges `added` into what the wallet waits with and writes it, with the wallet row locked: a sync,
 * an import and a retry can overlap, and each read its wallet before its own slow lookups. An
 * import also hands the rows that wait for their coin (`addedCoin`); both lists are kept in step.
 */
export async function writeAwaiting(
  wallets: Repository<CryptoWallet>,
  { id, workspaceId }: Pick<CryptoWallet, 'id' | 'workspaceId'>,
  added: AwaitingRow[],
  also?: (
    transactions: Repository<Transaction>,
    waiting: AwaitingRow[],
    waitingCoin: AwaitingCoinRow[],
  ) => Promise<Partial<Pick<CryptoWallet, 'balances' | 'lastSyncedAt' | 'lastSyncError'>>>,
  addedCoin: AwaitingCoinRow[] = [],
): Promise<void> {
  await wallets.manager.transaction(async manager => {
    const wallet = await manager.findOne(CryptoWallet, {
      where: { id, workspaceId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!wallet) return;
    const transactions = manager.getRepository(Transaction);
    const { awaitingRate, awaitingCoin } = await stillWaiting(
      transactions,
      wallet,
      added,
      addedCoin,
    );
    await manager.update(CryptoWallet, id, {
      awaitingRate,
      awaitingCoin,
      ...(await also?.(transactions, awaitingRate ?? [], awaitingCoin ?? [])),
    });
  });
}

/** What the workspace's wallets wait with: rows for a rate, and imported rows for a coin or its price. */
export interface Awaiting {
  rate: AwaitingRow[];
  coin: AwaitingCoinRow[];
  /**
   * Tickers of waiting rows that no coin is known for, for the person to choose, sorted.
   * Not those only CoinGecko's silence keeps unknown: a later retry names them.
   */
  choose: string[];
}

export async function awaitingRows(
  wallets: Repository<CryptoWallet>,
  workspaceId: string,
  coins: Pick<CryptoCoinsService, 'resolve'>,
): Promise<Awaiting> {
  const found = await wallets.find({
    where: { workspaceId },
    select: { id: true, awaitingRate: true, awaitingCoin: true },
  });
  const coin = found.flatMap(wallet => wallet.awaitingCoin ?? []);
  const unnamed = [...new Set(coin.filter(row => !row.coinId).map(row => row.asset))];
  const choose = unnamed.length > 0 ? (await coins.resolve(workspaceId, unnamed)).unknown : [];
  return {
    rate: found.flatMap(wallet => wallet.awaitingRate ?? []),
    coin,
    choose: [...choose].sort(),
  };
}

/** Per currency the earliest day waited for, beside what was already missing. */
export function gaps(rows: AwaitingRow[], known: readonly MissingRate[] = []): MissingRate[] {
  const first = new Map<string, MissingRate>();
  for (const gap of [
    ...known,
    ...rows.map(row => ({ currency: row.currency, firstDay: row.day })),
  ]) {
    const seen = first.get(gap.currency);
    if (!seen || gap.firstDay < seen.firstDay) first.set(gap.currency, gap);
  }
  return [...first.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

interface Flows {
  income: number | null;
  expense: number | null;
  missingRates?: string[];
  missing?: MissingRate[];
}

/**
 * The window's income and expense, null on a side with a movement still waiting: for a rate
 * (named in `missingRates`), or an imported row for its coin or its price (named in
 * `flowsWaiting`, so the page can say which coin the figure lacks).
 */
export function withAwaitingFlows<T extends Flows>(
  summary: T,
  awaiting: Awaiting,
  window: { since: string; until: string | null },
): T & { flowsWaiting?: ReturnType<typeof flowsWaiting>; awaitingCoin?: string[] } {
  const inWindow = (row: Pick<AwaitingRow, 'side' | 'day'>) =>
    row.side && row.day >= window.since && (!window.until || row.day < window.until);
  const waiting = awaiting.rate.filter(inWindow);
  const coins = flowsWaiting(awaiting.coin.filter(inWindow), new Set(awaiting.choose));
  // Whatever the window: a coin sold since, or rows of another month, still wait for the choice.
  const choose = awaiting.choose.length > 0 ? { awaitingCoin: awaiting.choose } : {};
  if (waiting.length === 0 && !coins) return { ...summary, ...choose };
  const has = (side: 'income' | 'expense') =>
    waiting.some(row => row.side === side) || (coins?.[side].length ?? 0) > 0;
  const missing = gaps(waiting, summary.missing);
  return {
    ...summary,
    income: has('income') ? null : summary.income,
    expense: has('expense') ? null : summary.expense,
    ...(waiting.length > 0
      ? {
          missingRates: [
            ...new Set([...(summary.missingRates ?? []), ...missing.map(gap => gap.currency)]),
          ].sort(),
          missing,
        }
      : {}),
    ...(coins ? { flowsWaiting: coins } : {}),
    ...choose,
  };
}

interface Totals {
  cost: number | null;
  unrealized: number | null;
  realized: number | null;
  missingRates?: string[];
  missing?: MissingRate[];
}

/**
 * While any row waits, what the portfolio cost and has gained is unknown, whichever window is
 * asked about: a total over the coins that do have a basis would read as the whole.
 */
export function withoutAwaitingTotals<T extends Totals>(summary: T, rows: AwaitingRow[]): T {
  if (rows.length === 0) return summary;
  const missing = gaps(rows, summary.missing);
  return {
    ...summary,
    cost: null,
    unrealized: null,
    realized: null,
    missingRates: [
      ...new Set([...(summary.missingRates ?? []), ...missing.map(gap => gap.currency)]),
    ].sort(),
    missing,
  };
}

interface Basis {
  asset: string;
  avgCost: number | null;
  cost: number | null;
  unrealized: number | null;
  unrealizedPercent: number | null;
  realized: number | null;
  basisIncomplete: boolean;
}

/** A coin with a movement still waiting has no cost basis to state. */
export function withoutAwaitingBasis<T extends Basis>(
  holdings: T[],
  rows: Array<Pick<AwaitingRow, 'asset'>>,
): T[] {
  const assets = new Set(rows.map(row => row.asset));
  return holdings.map(holding =>
    assets.has(holding.asset)
      ? {
          ...holding,
          avgCost: null,
          cost: null,
          unrealized: null,
          unrealizedPercent: null,
          realized: null,
          basisIncomplete: true,
        }
      : holding,
  );
}
