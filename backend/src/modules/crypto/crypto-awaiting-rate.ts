import type { Repository } from 'typeorm';
import type { MissingRate } from '../../contracts';
import { formatDay } from '../../contracts/money/day';
import { CryptoWallet } from '../../entities/crypto-wallet.entity';
import { Transaction } from '../../entities/transaction.entity';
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

/** What still waits after a sync or an import: the earlier and the new, less those now stored. */
export async function stillAwaiting(
  transactions: Repository<Transaction>,
  wallet: CryptoWallet,
  added: AwaitingRow[],
): Promise<AwaitingRow[] | null> {
  const byRef = new Map([...(wallet.awaitingRate ?? []), ...added].map(row => [row.ref, row]));
  if (byRef.size === 0) return null;
  const stored: Array<{ ref: string }> = await transactions.query(
    `SELECT concat_ws('|', crypto_tx_hash, crypto_asset, crypto_leg, transaction_type) AS ref
       FROM transactions WHERE workspace_id = $1 AND crypto_wallet_id = $2`,
    [wallet.workspaceId, wallet.id],
  );
  for (const { ref } of stored) byRef.delete(ref);
  return byRef.size > 0 ? [...byRef.values()] : null;
}

/**
 * Merges `added` into what the wallet waits with and writes it, with the wallet row locked: a sync,
 * an import and a retry can overlap, and each read its wallet before its own slow lookups.
 */
export async function writeAwaiting(
  wallets: Repository<CryptoWallet>,
  { id, workspaceId }: Pick<CryptoWallet, 'id' | 'workspaceId'>,
  added: AwaitingRow[],
  also?: (
    transactions: Repository<Transaction>,
    waiting: AwaitingRow[],
  ) => Promise<Partial<Pick<CryptoWallet, 'balances' | 'lastSyncedAt' | 'lastSyncError'>>>,
): Promise<void> {
  await wallets.manager.transaction(async manager => {
    const wallet = await manager.findOne(CryptoWallet, {
      where: { id, workspaceId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!wallet) return;
    const transactions = manager.getRepository(Transaction);
    const awaitingRate = await stillAwaiting(transactions, wallet, added);
    await manager.update(CryptoWallet, id, {
      awaitingRate,
      ...(await also?.(transactions, awaitingRate ?? [])),
    });
  });
}

export async function awaitingRows(
  wallets: Repository<CryptoWallet>,
  workspaceId: string,
): Promise<AwaitingRow[]> {
  const found = await wallets.find({
    where: { workspaceId },
    select: { id: true, awaitingRate: true },
  });
  return found.flatMap(wallet => wallet.awaitingRate ?? []);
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

/** The window's income and expense, null on a side with a movement still waiting. */
export function withAwaitingFlows<T extends Flows>(
  summary: T,
  rows: AwaitingRow[],
  window: { since: string; until: string | null },
): T {
  const waiting = rows.filter(
    row => row.side && row.day >= window.since && (!window.until || row.day < window.until),
  );
  if (waiting.length === 0) return summary;
  const has = (side: AwaitingRow['side']) => waiting.some(row => row.side === side);
  const missing = gaps(waiting, summary.missing);
  return {
    ...summary,
    income: has('income') ? null : summary.income,
    expense: has('expense') ? null : summary.expense,
    missingRates: [
      ...new Set([...(summary.missingRates ?? []), ...missing.map(gap => gap.currency)]),
    ].sort(),
    missing,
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
export function withoutAwaitingBasis<T extends Basis>(holdings: T[], rows: AwaitingRow[]): T[] {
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
