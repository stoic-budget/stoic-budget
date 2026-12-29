import { createHash, randomUUID } from 'node:crypto';
import type { Repository } from 'typeorm';
import { roundToScale } from '../../common/utils/money.util';
import type { CryptoWallet, CryptoWalletBalance } from '../../entities/crypto-wallet.entity';
import {
  Transaction,
  TransactionType,
  TransferPairKind,
  TransferPairSource,
} from '../../entities/transaction.entity';
import { WorkspaceCoin } from '../../entities/workspace-coin.entity';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { rateOrNull } from '../exchange-rates/rate-lookup';
import { COINGECKO_IDS } from './crypto.constants';
import type { AwaitingCoinRow } from './crypto-awaiting-coin';
import { type AwaitingRow, awaitingRef } from './crypto-awaiting-rate';
import type { ExchangeEntry, ExchangeName } from './crypto-exchange-csv';
import { type Correction, correctStored } from './crypto-import-corrections';
import type { CoinIds, CryptoPriceService } from './crypto-price.service';
import { isReward } from './crypto-rewards';
import { isSimpleEarn, redeemedBeyond } from './crypto-simple-earn';
import { addDecimals } from './crypto-transfer.mapper';

const DAY_MS = 86_400_000;

/** What became of one row of a file. */
export type RowOutcome =
  | { stored: string }
  /** Imported before; `correction` when this reading changed the stored row. */
  | { repeat: true; correction?: Correction }
  /** No rate from `currency` to the workspace currency on its day. */
  | { noRate: string }
  /** No coin known for its ticker (`coinId` absent), or no price for it now. */
  | { waitsForCoin: true; coinId?: string };

/** What a coin was worth on a day, or why there is no figure yet. */
type DayPrice = number | 'never' | 'no-coin' | 'later';

/**
 * Prices one file's rows. The prices of every coin are fetched first, one request a
 * coin for the whole window; the free tier answers about five calls a minute, so a
 * lookup per date ran out of them a few rows in and the rest of the file was lost.
 * Once CoinGecko refuses, it is not asked again for this file: the rows left wait
 * with the wallet and the hourly retry books them.
 */
export class ImportPricing {
  private refused = false;

  constructor(
    private readonly prices: CryptoPriceService,
    readonly ids: CoinIds,
  ) {}

  async prime(entries: ExchangeEntry[]): Promise<void> {
    const priced = entries.filter(entry => !entry.value && this.ids[entry.asset]);
    if (priced.length === 0) return;
    const first = priced.reduce((day, entry) => (entry.date < day ? entry.date : day), '9999');
    const from = new Date(new Date(`${first}T00:00:00.000Z`).getTime() - DAY_MS);
    await this.prices
      .primeHistoricalPrices(
        this.ids,
        priced.map(entry => entry.asset),
        from,
        new Date(),
      )
      .catch(() => {
        this.refused = true;
      });
  }

  async usd(asset: string, date: Date): Promise<DayPrice> {
    const coinId = this.ids[asset];
    if (!coinId) return 'no-coin';
    let price: number | null;
    try {
      price = this.refused
        ? await this.prices.storedUsdPrice(this.ids, asset, date)
        : await this.prices.getUsdPrice(this.ids, asset, date);
    } catch {
      this.refused = true;
      price = null;
    }
    if (price !== null) return price;
    // A day older than the free tier serves will never get a price: stored without one (#692).
    return this.prices.neverPriced(this.ids, asset, date) ? 'never' : 'later';
  }
}

export interface RowDeps {
  transactions: Repository<Transaction>;
  rates: ExchangeRatesService;
}

/**
 * One row. The money is what the file says the row cost or fetched when it says
 * so — that, and not a market average, is what the user actually paid. Only when
 * the export states no money (Kraken and Binance put the fiat side on a row of
 * its own, which would double-count) is the price of the day used instead.
 */
export async function persistRow(
  deps: RowDeps,
  wallet: CryptoWallet,
  entry: ExchangeEntry,
  exchange: ExchangeName,
  currency: string,
  pricing: ImportPricing,
): Promise<RowOutcome> {
  const date = new Date(`${entry.date}T00:00:00.000Z`);
  const amount = Math.abs(entry.amount);
  // Before pricing: a stored row needs none, and an unpriced day must not keep it uncorrected.
  const before = await correctStored(
    deps.transactions,
    wallet,
    entry,
    exchange,
    reference(exchange, entry.reference),
  );
  if (before) return { repeat: true, ...before };
  let fiat: number | null;
  if (entry.value) {
    const rate =
      entry.value.currency === currency
        ? 1
        : await rateOrNull(deps.rates, entry.value.currency, currency, wallet.workspaceId, date);
    if (rate === null) return { noRate: entry.value.currency };
    fiat = roundToScale(entry.value.amount * rate);
  } else {
    const usd = await pricing.usd(entry.asset, date);
    if (usd === 'no-coin') return { waitsForCoin: true };
    if (usd === 'later') return { waitsForCoin: true, coinId: pricing.ids[entry.asset] };
    if (usd === 'never') {
      fiat = null;
    } else {
      const usdRate = await rateOrNull(deps.rates, 'USD', currency, wallet.workspaceId, date);
      if (usdRate === null) return { noRate: 'USD' };
      fiat = roundToScale(amount * usd * usdRate);
    }
  }
  const coinId = entry.value || COINGECKO_IDS[entry.asset] ? null : pricing.ids[entry.asset];
  const id = coinId
    ? await insertAtCoin(deps.transactions, wallet, entry, coinId, row =>
        insertRow(row, wallet, entry, exchange, currency, fiat),
      )
    : await insertRow(deps.transactions, wallet, entry, exchange, currency, fiat);
  if (id === 'coin-changed') return { waitsForCoin: true };
  return id ? { stored: id } : { repeat: true };
}

/**
 * Stores a row priced at the coin the workspace chose for its ticker, if that is still the
 * coin. The choice is read FOR SHARE in the row's transaction and `PUT /crypto/coins` takes
 * it FOR UPDATE, so a swap either waits for the row and then sees it (409), or lands first
 * and the row waits for the new coin instead of being booked at the old one's price.
 */
async function insertAtCoin(
  transactions: Repository<Transaction>,
  wallet: CryptoWallet,
  entry: ExchangeEntry,
  coinId: string,
  insert: (transactions: Repository<Transaction>) => Promise<string | null>,
): Promise<string | null | 'coin-changed'> {
  return transactions.manager.transaction(async manager => {
    const chosen = await manager.getRepository(WorkspaceCoin).findOne({
      where: { workspaceId: wallet.workspaceId, ticker: entry.asset },
      lock: { mode: 'pessimistic_read' },
    });
    if (chosen?.coingeckoId !== coinId) return 'coin-changed';
    return insert(manager.getRepository(Transaction));
  });
}

async function insertRow(
  transactions: Repository<Transaction>,
  wallet: CryptoWallet,
  entry: ExchangeEntry,
  exchange: ExchangeName,
  currency: string,
  fiatAmount: number | null,
): Promise<string | null> {
  const amount = Math.abs(entry.amount);
  const isIncome = entry.amount > 0;
  const cryptoTxHash = reference(exchange, entry.reference);
  // A trade and a move are not income and not spending; a one-leg transfer is
  // exactly how the rest of Seneca already says that about a row.
  const neutral = entry.kind === 'trade' || entry.kind === 'move';
  const purpose = entry.description || `${entry.kind} ${amount} ${entry.asset}`;
  const result = await transactions
    .createQueryBuilder()
    .insert()
    .into(Transaction)
    .values({
      workspaceId: wallet.workspaceId,
      cryptoWalletId: wallet.id,
      cryptoAsset: entry.asset,
      cryptoAmount: String(amount),
      cryptoTxHash,
      cryptoLeg: legOf(entry),
      cryptoReward: isReward(exchange, entry),
      transactionDate: new Date(`${entry.date}T00:00:00.000Z`),
      counterpartyName: exchange,
      counterpartyBank: exchange,
      paymentPurpose: fiatAmount === null ? `${purpose} · no price for this date` : purpose,
      amount: fiatAmount,
      debit: isIncome ? null : fiatAmount,
      credit: isIncome ? fiatAmount : null,
      currency,
      transactionType: isIncome ? TransactionType.INCOME : TransactionType.EXPENSE,
      documentNumber: entry.reference.slice(0, 100),
      isVerified: true,
      ...(neutral
        ? {
            // A pair of one: the row is simply not spending, and `transferPairId`
            // is what every total in Seneca already reads to know that.
            transferPairId: randomUUID(),
            transferPairSource: TransferPairSource.AUTO,
            transferPairKind: TransferPairKind.TRANSFER,
          }
        : {}),
    })
    .orIgnore()
    .execute();

  // No row back: the unique index refused a repeated import.
  return Array.isArray(result.raw)
    ? ((result.raw[0] as { id?: string } | undefined)?.id ?? null)
    : null;
}

/**
 * Each coin's net amount over the wallet's stored rows, plus the rows that
 * are not stored; what is gone (zero or less) is left out. A Simple Earn
 * subscription or redemption counts only as far as `redeemedBeyond` says.
 */
export async function storedBalances(
  transactions: Repository<Transaction>,
  wallet: CryptoWallet,
  unstored: ExchangeEntry[],
): Promise<CryptoWalletBalance[]> {
  const rows: Array<{ asset: string; amount: string; inEarn: string }> = await transactions.query(
    `SELECT "crypto_asset" AS "asset",
            COALESCE(SUM("signed") FILTER (WHERE NOT "simple_earn"), 0)::text AS "amount",
            COALESCE(SUM("signed") FILTER (WHERE "simple_earn"), 0)::text AS "inEarn"
       FROM (SELECT "crypto_asset",
                    CASE WHEN "transaction_type" = 'income' THEN "crypto_amount"::numeric
                         ELSE -"crypto_amount"::numeric END AS "signed",
                    -- The document number is the file's own row: date|operation|coin|change.
                    ("crypto_tx_hash" LIKE 'csv:binance:%' AND "crypto_leg" = 'move'
                      AND COALESCE("document_number", '')
                          ~* '^[0-9-]{10}\\|simple earn [^|]*(subscription|redemption)')
                      IS TRUE AS "simple_earn"
               FROM "transactions"
              WHERE "workspace_id" = $1 AND "crypto_wallet_id" = $2
                AND "crypto_asset" IS NOT NULL AND NOT "is_duplicate") AS "counted"
      GROUP BY "crypto_asset"
      ORDER BY "crypto_asset"`,
    [wallet.workspaceId, wallet.id],
  );
  const byAsset = new Map(rows.map(row => [row.asset, row.amount]));
  const inEarn = new Map(rows.map(row => [row.asset, row.inEarn]));
  const exchange = wallet.label as ExchangeName;
  for (const entry of unstored) {
    const sums = entry.kind === 'move' && isSimpleEarn(exchange, entry) ? inEarn : byAsset;
    // String keeps 0.3 as 0.3; an exponent (1e-18) would not parse as a decimal.
    const text = String(entry.amount);
    sums.set(
      entry.asset,
      addDecimals(
        sums.get(entry.asset) ?? '0',
        text.includes('e') ? entry.amount.toFixed(18) : text,
      ),
    );
  }
  for (const [asset, amount] of await redeemedBeyond(transactions, wallet, unstored)) {
    byAsset.set(asset, addDecimals(byAsset.get(asset) ?? '0', amount));
  }
  // `numeric` prints every decimal place: 1.500000000000000000 is kept as 1.5.
  const plain = (amount: string) => (amount.includes('.') ? amount.replace(/\.?0+$/, '') : amount);
  return [...byAsset.entries()]
    .filter(([, amount]) => Number(amount) > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([asset, amount]) => ({ asset, amount: plain(amount) }));
}

/**
 * The idempotency key. It goes in the same column an on-chain hash does, so a
 * second import of the same file loses the race with itself exactly as a repeated
 * chain sync does. Never change it: a file imported before would be written twice.
 */
export function reference(exchange: ExchangeName, row: string): string {
  const digest = createHash('sha256').update(`${exchange}|${row}`).digest('hex').slice(0, 40);
  return `csv:${exchange.toLowerCase()}:${digest}`;
}

function legOf(entry: ExchangeEntry): 'fee' | 'move' | 'value' {
  return entry.kind === 'fee' ? 'fee' : entry.kind === 'move' ? 'move' : 'value';
}

function refAndSide(exchange: ExchangeName, entry: ExchangeEntry) {
  const type = entry.amount > 0 ? 'income' : 'expense';
  return {
    ref: awaitingRef(reference(exchange, entry.reference), entry.asset, legOf(entry), type),
    side: entry.kind === 'trade' || entry.kind === 'move' ? null : type,
  } as const;
}

/** A row waiting for the rate from `currency`. */
export function awaitingRateEntry(
  exchange: ExchangeName,
  entry: ExchangeEntry,
  currency: string,
): AwaitingRow {
  return { ...refAndSide(exchange, entry), asset: entry.asset, currency, day: entry.date, entry };
}

/** A row waiting for its coin, or for the price of a coin it is known as (`coinId`). */
export function awaitingCoinEntry(
  exchange: ExchangeName,
  entry: ExchangeEntry,
  coinId?: string,
): AwaitingCoinRow {
  return {
    ...refAndSide(exchange, entry),
    asset: entry.asset,
    day: entry.date,
    ...(coinId ? { coinId } : {}),
    entry,
  };
}
