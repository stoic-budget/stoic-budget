import { createHash, randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { roundToScale } from '../../common/utils/money.util';
import {
  CryptoWallet,
  type CryptoWalletBalance,
  CryptoWalletKind,
} from '../../entities/crypto-wallet.entity';
import {
  Transaction,
  TransactionType,
  TransferPairKind,
  TransferPairSource,
} from '../../entities/transaction.entity';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { rateOrNull } from '../exchange-rates/rate-lookup';
import type { TransactionsImportedEvent } from '../notifications/events/notification-events';
import { type AwaitingRow, awaitingRef, writeAwaiting } from './crypto-awaiting-rate';
import { CryptoBalanceService } from './crypto-balance.service';
import { type ExchangeEntry, type ExchangeName, parseExchangeCsv } from './crypto-exchange-csv';
import { pairExchangeMoves } from './crypto-exchange-moves';
import { CryptoHoldingsService } from './crypto-holdings.service';
import { CryptoPriceService } from './crypto-price.service';
import { addDecimals } from './crypto-transfer.mapper';

/** A row no price could be found for: not stored, but still held. */
const UNPRICED = Symbol('unpriced');
/** A row left out because `noRate` has no rate, not because its coin has no price. */
type NoRate = { noRate: string };

export interface ExchangeImportResult {
  exchange: ExchangeName;
  /** Rows written now. Re-importing the same file writes none. */
  imported: number;
  /** Rows the file held that we already had, or could not price. */
  skipped: number;
  walletId: string;
}

/**
 * Brings an exchange account into Seneca from the CSV the exchange exports.
 *
 * Most people's coins are not on a chain we can read. The account becomes a
 * wallet of kind `exchange` whose balances are the net of every row imported,
 * and every row becomes a transaction — so the same cost basis, net worth and
 * reports work on it as on an address we sync.
 *
 * What a row counts as follows one rule: only money that entered or left the
 * user's hands is income or spending. A trade swaps one holding for another and
 * a move carries coins between places they already own, so both are booked as
 * one-leg transfers and stay out of every income and spending figure; interest
 * the exchange paid is income, and its fees are spending.
 */
@Injectable()
export class CryptoImportService {
  constructor(
    @InjectRepository(CryptoWallet)
    private readonly walletRepo: Repository<CryptoWallet>,
    @InjectRepository(Transaction)
    private readonly transactionRepo: Repository<Transaction>,
    private readonly priceService: CryptoPriceService,
    private readonly exchangeRatesService: ExchangeRatesService,
    private readonly holdingsService: CryptoHoldingsService,
    private readonly balanceService: CryptoBalanceService,
    @Optional() private readonly eventEmitter?: EventEmitter2,
  ) {}

  async importCsv(workspaceId: string, userId: string, csv: string): Promise<ExchangeImportResult> {
    const parsed = parseExchangeCsv(csv);
    if (!parsed) {
      throw new BadRequestException(appError('CRYPTO_IMPORT_UNSUPPORTED_FILE'));
    }
    if (parsed.entries.length === 0) {
      throw new BadRequestException(appError('CRYPTO_IMPORT_EMPTY'));
    }

    const currency = await this.holdingsService.getWorkspaceCurrency(workspaceId);
    const wallet = await this.getOrCreateWallet(workspaceId, userId, parsed.exchange);

    const importedIds: string[] = [];
    const unpriced: ExchangeEntry[] = [];
    let skipped = 0;
    const noRate = new Set<string>();
    const awaiting: AwaitingRow[] = [];
    for (const entry of parsed.entries) {
      const writtenId = await this.persist(wallet, entry, parsed.exchange, currency);
      if (writtenId === UNPRICED) {
        unpriced.push(entry);
      } else if (typeof writtenId === 'object' && writtenId) {
        noRate.add(writtenId.noRate);
        awaiting.push(awaitingEntry(parsed.exchange, entry, writtenId.noRate));
      }
      if (typeof writtenId === 'string') {
        importedIds.push(writtenId);
      } else {
        skipped += 1;
      }
    }
    const imported = importedIds.length;

    // What the account holds is every row stored for it, from this file and the
    // ones before: a January and a February export add up instead of the second
    // replacing the first (#689). A row still waiting for a rate is added too. A
    // row no price was found for is not stored, so this file's ones are added as
    // they are; an earlier file's are not known.
    await writeAwaiting(this.walletRepo, wallet, awaiting, async (transactions, waiting) => {
      const waitingRefs = new Set(waiting.map(row => row.ref));
      return {
        balances: await storedBalances(transactions, wallet, [
          ...waiting.flatMap(row => row.entry ?? []),
          ...unpriced.filter(
            entry => !waitingRefs.has(awaitingEntry(parsed.exchange, entry, '').ref),
          ),
        ]),
        lastSyncedAt: new Date(),
        lastSyncError: null,
      };
    });
    await this.announce(workspaceId, userId, importedIds);

    return {
      exchange: parsed.exchange,
      imported,
      skipped,
      walletId: wallet.id,
      ...(noRate.size > 0 ? { missingRates: [...noRate].sort() } : {}),
    };
  }

  /** Books the imported rows that waited for a rate, from what was kept of them. */
  async retryAwaiting(wallet: CryptoWallet): Promise<void> {
    const exchange = wallet.label as ExchangeName;
    const currency = await this.holdingsService.getWorkspaceCurrency(wallet.workspaceId);
    const importedIds: string[] = [];
    for (const { entry } of wallet.awaitingRate ?? []) {
      const writtenId = entry && (await this.persist(wallet, entry, exchange, currency));
      if (typeof writtenId === 'string') importedIds.push(writtenId);
    }
    if (importedIds.length === 0) return;
    // The balances stay: a row only moves from waiting to stored, and the coins the last
    // import counted without a price are in no list they could be rebuilt from.
    await writeAwaiting(this.walletRepo, wallet, []);
    await this.announce(wallet.workspaceId, wallet.connectedByUserId, importedIds);
  }

  private async announce(
    workspaceId: string,
    userId: string | null,
    importedIds: string[],
  ): Promise<void> {
    await this.balanceService.writePortfolioSnapshot(workspaceId, userId);
    if (importedIds.length === 0) return;
    // A withdrawal to the user's own wallet is one move with its arrival there (#695).
    await pairExchangeMoves(this.transactionRepo, workspaceId);
    this.eventEmitter?.emit('transactions.imported', {
      workspaceId,
      source: 'crypto_import',
      transactionIds: importedIds,
    } satisfies TransactionsImportedEvent);
  }

  /**
   * One row. The money is what the file says the row cost or fetched when it says
   * so — that, and not a market average, is what the user actually paid. Only when
   * the export states no money (Kraken and Binance put the fiat side on a row of
   * its own, which would double-count) is the price of the day used instead.
   */
  private async persist(
    wallet: CryptoWallet,
    entry: ExchangeEntry,
    exchange: ExchangeName,
    currency: string,
  ): Promise<string | null | typeof UNPRICED | NoRate> {
    const date = new Date(`${entry.date}T00:00:00.000Z`);
    const amount = Math.abs(entry.amount);
    const stated = await this.statedValue(entry, date, currency, wallet.workspaceId);
    const fiatAmount =
      stated ?? (await this.marketValue(entry, amount, date, currency, wallet.workspaceId));
    // Priced later rather than booked at zero; a re-import picks it up.
    if (fiatAmount === null) return UNPRICED;
    if (typeof fiatAmount === 'object') return fiatAmount;
    const isIncome = entry.amount > 0;
    const id = reference(exchange, entry.reference);
    // A trade and a move are not income and not spending; a one-leg transfer is
    // exactly how the rest of Seneca already says that about a row.
    const neutral = entry.kind === 'trade' || entry.kind === 'move';

    const result = await this.transactionRepo
      .createQueryBuilder()
      .insert()
      .into(Transaction)
      .values({
        workspaceId: wallet.workspaceId,
        cryptoWalletId: wallet.id,
        cryptoAsset: entry.asset,
        cryptoAmount: String(amount),
        cryptoTxHash: id,
        cryptoLeg: legOf(entry),
        transactionDate: date,
        counterpartyName: exchange,
        counterpartyBank: exchange,
        paymentPurpose: entry.description || `${entry.kind} ${amount} ${entry.asset}`,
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

  /** The money the file states for a row, in the workspace currency. */
  private async statedValue(
    entry: ExchangeEntry,
    date: Date,
    currency: string,
    workspaceId: string,
  ): Promise<number | null | NoRate> {
    if (!entry.value) {
      return null;
    }
    if (entry.value.currency === currency) {
      return roundToScale(entry.value.amount);
    }
    const rate = await rateOrNull(
      this.exchangeRatesService,
      entry.value.currency,
      currency,
      workspaceId,
      date,
    );
    return rate === null
      ? { noRate: entry.value.currency }
      : roundToScale(entry.value.amount * rate);
  }

  /** What the coin was worth that day, for a file that states no money. */
  private async marketValue(
    entry: ExchangeEntry,
    amount: number,
    date: Date,
    currency: string,
    workspaceId: string,
  ): Promise<number | null | NoRate> {
    const usdPrice = await this.priceService.getUsdPrice(entry.asset, date).catch(() => null);
    if (usdPrice === null) {
      return null;
    }
    const usdRate = await rateOrNull(this.exchangeRatesService, 'USD', currency, workspaceId, date);
    return usdRate === null ? { noRate: 'USD' } : roundToScale(amount * usdPrice * usdRate);
  }

  /** One wallet per exchange per workspace, created on the first import. */
  private async getOrCreateWallet(
    workspaceId: string,
    userId: string,
    exchange: ExchangeName,
  ): Promise<CryptoWallet> {
    const existing = await this.walletRepo.findOne({
      where: { workspaceId, kind: CryptoWalletKind.EXCHANGE, label: exchange },
    });
    if (existing) {
      return existing;
    }
    return this.walletRepo.save(
      this.walletRepo.create({
        workspaceId,
        address: null,
        kind: CryptoWalletKind.EXCHANGE,
        // Not a chain: nothing may try to sync this wallet from one.
        chainId: 0,
        label: exchange,
        balances: [],
        connectedByUserId: userId,
      }),
    );
  }
}

/**
 * Each coin's net amount over the wallet's stored rows, plus the rows that
 * are not stored; what is gone (zero or less) is left out.
 */
async function storedBalances(
  transactions: Repository<Transaction>,
  wallet: CryptoWallet,
  unstored: ExchangeEntry[],
): Promise<CryptoWalletBalance[]> {
  const rows: Array<{ asset: string; amount: string }> = await transactions.query(
    `SELECT "crypto_asset" AS "asset",
            SUM(CASE WHEN "transaction_type" = 'income' THEN "crypto_amount"::numeric
                     ELSE -"crypto_amount"::numeric END)::text AS "amount"
       FROM "transactions"
      WHERE "workspace_id" = $1 AND "crypto_wallet_id" = $2
        AND "crypto_asset" IS NOT NULL AND NOT "is_duplicate"
      GROUP BY "crypto_asset"
      ORDER BY "crypto_asset"`,
    [wallet.workspaceId, wallet.id],
  );
  const byAsset = new Map(rows.map(row => [row.asset, row.amount]));
  for (const entry of unstored) {
    // String keeps 0.3 as 0.3; an exponent (1e-18) would not parse as a decimal.
    const text = String(entry.amount);
    byAsset.set(
      entry.asset,
      addDecimals(
        byAsset.get(entry.asset) ?? '0',
        text.includes('e') ? entry.amount.toFixed(18) : text,
      ),
    );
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
 * chain sync does.
 */
function reference(exchange: ExchangeName, row: string): string {
  const digest = createHash('sha256').update(`${exchange}|${row}`).digest('hex').slice(0, 40);
  return `csv:${exchange.toLowerCase()}:${digest}`;
}

function legOf(entry: ExchangeEntry): 'fee' | 'move' | 'value' {
  return entry.kind === 'fee' ? 'fee' : entry.kind === 'move' ? 'move' : 'value';
}

function awaitingEntry(
  exchange: ExchangeName,
  entry: ExchangeEntry,
  currency: string,
): AwaitingRow {
  const type = entry.amount > 0 ? 'income' : 'expense';
  return {
    ref: awaitingRef(reference(exchange, entry.reference), entry.asset, legOf(entry), type),
    asset: entry.asset,
    currency,
    day: entry.date,
    side: entry.kind === 'trade' || entry.kind === 'move' ? null : type,
    entry,
  };
}
