import { BadRequestException, Injectable, Logger, Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { ActorType, AuditAction, EntityType } from '../../entities/audit-event.entity';
import { CryptoWallet, CryptoWalletKind } from '../../entities/crypto-wallet.entity';
import { Transaction } from '../../entities/transaction.entity';
import { AuditService } from '../audit/audit.service';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import type { TransactionsImportedEvent } from '../notifications/events/notification-events';
import type { AwaitingCoinRow } from './crypto-awaiting-coin';
import { type AwaitingRow, writeAwaiting } from './crypto-awaiting-rate';
import { CryptoBalanceService } from './crypto-balance.service';
import { CryptoCoinsService } from './crypto-coins.service';
import { type ExchangeEntry, type ExchangeName, parseExchangeCsv } from './crypto-exchange-csv';
import { pairExchangeMoves } from './crypto-exchange-moves';
import { CryptoHoldingsService } from './crypto-holdings.service';
import type { Correction } from './crypto-import-corrections';
import {
  awaitingCoinEntry,
  awaitingRateEntry,
  ImportPricing,
  persistRow,
  storedBalances,
} from './crypto-import-rows';
import { CryptoPriceService } from './crypto-price.service';

export interface ExchangeImportResult {
  exchange: ExchangeName;
  /** Rows written now. Re-importing the same file writes none. */
  imported: number;
  /** Rows the file held that we already had, or that wait for a rate, a coin or a price. */
  skipped: number;
  walletId: string;
  /** Rows stored before that this import read differently and changed. */
  corrected?: number;
  missingRates?: string[];
  /** Tickers no coin is known for: the user picks which coin each one is. */
  unknownCoins?: string[];
  /** Coins this import matched by itself from the top 250, named so a wrong match is seen. */
  matchedCoins?: Array<{ ticker: string; coingeckoId: string; name: string }>;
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
  private readonly logger = new Logger(CryptoImportService.name);

  constructor(
    @InjectRepository(CryptoWallet)
    private readonly walletRepo: Repository<CryptoWallet>,
    @InjectRepository(Transaction)
    private readonly transactionRepo: Repository<Transaction>,
    private readonly priceService: CryptoPriceService,
    private readonly exchangeRatesService: ExchangeRatesService,
    private readonly holdingsService: CryptoHoldingsService,
    private readonly balanceService: CryptoBalanceService,
    private readonly coins: CryptoCoinsService,
    private readonly auditService: AuditService,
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
    const coins = await this.coins.resolve(
      workspaceId,
      parsed.entries.map(entry => entry.asset),
      { save: true },
    );
    const { stored, waitRate, waitCoin, corrections } = await this.book(
      wallet,
      parsed.exchange,
      parsed.entries,
      currency,
      new ImportPricing(this.priceService, coins.ids),
    );

    // What the account holds is every row stored for it, from this file and the
    // ones before: a January and a February export add up instead of the second
    // replacing the first (#689). A row not stored yet waits with the wallet, for a
    // rate or for its coin, and is added too: no row of any file is left out.
    await writeAwaiting(
      this.walletRepo,
      wallet,
      waitRate,
      async (transactions, waiting, waitingCoin) => ({
        balances: await storedBalances(transactions, wallet, [
          ...waiting.flatMap(row => row.entry ?? []),
          ...waitingCoin.map(row => row.entry),
        ]),
        lastSyncedAt: new Date(),
        lastSyncError: null,
      }),
      waitCoin,
    );
    await this.recordCorrections(wallet, userId, corrections);
    await this.announce(workspaceId, userId, stored, corrections.length > 0);

    const noRate = new Set(waitRate.map(row => row.currency));
    // Rows that wait for CoinGecko, not for the person: said, so the import does not look whole.
    const late = [...new Set(waitCoin.map(row => row.asset))].filter(
      asset => !coins.unknown.includes(asset),
    );
    return {
      exchange: parsed.exchange,
      imported: stored.length,
      skipped: parsed.entries.length - stored.length,
      walletId: wallet.id,
      ...(corrections.length > 0 ? { corrected: corrections.length } : {}),
      ...(noRate.size > 0 ? { missingRates: [...noRate].sort() } : {}),
      ...(coins.unknown.length > 0 ? { unknownCoins: [...coins.unknown].sort() } : {}),
      ...(late.length > 0 ? { pendingCoins: late.sort() } : {}),
      ...(coins.matched.length > 0
        ? { matchedCoins: [...coins.matched].sort((a, b) => a.ticker.localeCompare(b.ticker)) }
        : {}),
    };
  }

  /**
   * Books the imported rows that waited for a rate, a coin or a price, from what was
   * kept of them. The balances stay: a row only moves from waiting to stored. Returns
   * how many were stored.
   */
  async retryAwaiting(wallet: CryptoWallet): Promise<number> {
    const exchange = wallet.label as ExchangeName;
    const entries = [
      ...(wallet.awaitingRate ?? []).flatMap(row => row.entry ?? []),
      ...(wallet.awaitingCoin ?? []).map(row => row.entry),
    ];
    if (entries.length === 0) return 0;
    const currency = await this.holdingsService.getWorkspaceCurrency(wallet.workspaceId);
    const coins = await this.coins.resolve(
      wallet.workspaceId,
      entries.map(entry => entry.asset),
      { save: true },
    );
    const pricing = new ImportPricing(this.priceService, coins.ids);
    const { stored, waitRate, waitCoin } = await this.book(
      wallet,
      exchange,
      entries,
      currency,
      pricing,
    );
    await writeAwaiting(this.walletRepo, wallet, waitRate, undefined, waitCoin);
    if (stored.length > 0) {
      await this.announce(wallet.workspaceId, wallet.connectedByUserId, stored);
    }
    return stored.length;
  }

  /** The exchange wallets of the workspace with rows waiting, each retried; how many were stored. */
  async retryWorkspace(workspaceId: string): Promise<number> {
    const wallets = await this.walletRepo.find({
      where: { workspaceId, kind: CryptoWalletKind.EXCHANGE },
    });
    let booked = 0;
    for (const wallet of wallets) {
      booked += await this.retryAwaiting(wallet);
    }
    return booked;
  }

  /** Stores what can be stored now; the rest is sorted into what it waits for. */
  private async book(
    wallet: CryptoWallet,
    exchange: ExchangeName,
    entries: ExchangeEntry[],
    currency: string,
    pricing: ImportPricing,
  ): Promise<{
    stored: string[];
    waitRate: AwaitingRow[];
    waitCoin: AwaitingCoinRow[];
    corrections: Correction[];
  }> {
    await pricing.prime(entries);
    const deps = { transactions: this.transactionRepo, rates: this.exchangeRatesService };
    const stored: string[] = [];
    const waitRate: AwaitingRow[] = [];
    const waitCoin: AwaitingCoinRow[] = [];
    const corrections: Correction[] = [];
    for (const entry of entries) {
      const outcome = await persistRow(deps, wallet, entry, exchange, currency, pricing);
      if ('stored' in outcome) stored.push(outcome.stored);
      if ('repeat' in outcome && outcome.correction) corrections.push(outcome.correction);
      if ('noRate' in outcome) waitRate.push(awaitingRateEntry(exchange, entry, outcome.noRate));
      if ('waitsForCoin' in outcome) {
        waitCoin.push(awaitingCoinEntry(exchange, entry, outcome.coinId));
      }
    }
    return { stored, waitRate, waitCoin, corrections };
  }

  /** Stored rows the file was read differently for: what each was and became. */
  private async recordCorrections(
    wallet: CryptoWallet,
    userId: string,
    corrections: Correction[],
  ): Promise<void> {
    if (corrections.length === 0) return;
    try {
      await this.auditService.createEvent({
        workspaceId: wallet.workspaceId,
        actorType: ActorType.USER,
        actorId: userId,
        entityType: EntityType.CRYPTO_WALLET,
        entityId: wallet.id,
        action: AuditAction.UPDATE,
        diff: {
          before: { rows: corrections.map(correction => correction.before) },
          after: { rows: corrections.map(correction => correction.after) },
        },
        meta: { correctedRows: corrections.length },
        isUndoable: false,
      });
    } catch (error: unknown) {
      this.logger.warn(`Audit event failed for corrected crypto rows: ${String(error)}`);
    }
  }

  private async announce(
    workspaceId: string,
    userId: string | null,
    importedIds: string[],
    corrected = false,
  ): Promise<void> {
    await this.balanceService.writePortfolioSnapshot(workspaceId, userId);
    // A withdrawal to the user's own wallet is one move with its arrival there (#695).
    if (corrected || importedIds.length > 0) {
      await pairExchangeMoves(this.transactionRepo, workspaceId);
    }
    if (importedIds.length === 0) return;
    this.eventEmitter?.emit('transactions.imported', {
      workspaceId,
      source: 'crypto_import',
      transactionIds: importedIds,
    } satisfies TransactionsImportedEvent);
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
