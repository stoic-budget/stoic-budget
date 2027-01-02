import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Cache } from 'cache-manager';
import type { Repository } from 'typeorm';
import { appError } from '../../common/errors/app-error';
import { addDays, formatDay } from '../../common/recurrence/date-only';
import { onlyCounted } from '../../common/utils/counted-transactions.util';
import type { CryptoCoinDetail, CryptoCoinPlace } from '../../contracts';
import { CryptoPrice } from '../../entities/crypto-price.entity';
import { CryptoWallet, CryptoWalletKind } from '../../entities/crypto-wallet.entity';
import { Transaction } from '../../entities/transaction.entity';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { earliestMissing, gapOf } from '../exchange-rates/missing-days';
import { CHAIN_NAMES } from './crypto.constants';
import { awaitingCoinRows } from './crypto-awaiting-coin';
import { coinEarned } from './crypto-coin-earned';
import { coinPriceHistory } from './crypto-coin-history';
import { CryptoCoinsService } from './crypto-coins.service';
import { CryptoHoldingsService, countedBalances, rateNotes } from './crypto-holdings.service';
import { lotEventsFromRows } from './crypto-lot-events';
import { CryptoPriceService, FREE_HISTORY_DAYS } from './crypto-price.service';
import { chainRowsOfBuiltInsOnly, recentTransfers } from './crypto-recent-transfers';
import { addDecimals } from './crypto-transfer.mapper';

/**
 * One coin's card: what the holdings table says about it, where it is held, its price over
 * the year with the purchases and sales on it, and what still waits. Read-only: nothing here
 * saves a coin match, and the price history is asked for only when a card opens.
 */
@Injectable()
export class CryptoCoinDetailService {
  private readonly logger = new Logger(CryptoCoinDetailService.name);

  constructor(
    @InjectRepository(CryptoWallet)
    private readonly walletRepo: Repository<CryptoWallet>,
    @InjectRepository(Transaction)
    private readonly transactionRepo: Repository<Transaction>,
    @InjectRepository(CryptoPrice)
    private readonly priceRepo: Repository<CryptoPrice>,
    @Inject(CACHE_MANAGER)
    private readonly cache: Cache,
    private readonly holdings: CryptoHoldingsService,
    private readonly coins: CryptoCoinsService,
    private readonly prices: CryptoPriceService,
    private readonly exchangeRates: ExchangeRatesService,
  ) {}

  async detail(workspaceId: string, rawAsset: string): Promise<CryptoCoinDetail> {
    const asset = rawAsset.toUpperCase();
    const currency = await this.holdings.getWorkspaceCurrency(workspaceId);
    const [result, wallets, rows, resolution] = await Promise.all([
      this.holdings.getHoldings(workspaceId, currency),
      this.walletRepo.find({
        where: { workspaceId },
        select: {
          id: true,
          kind: true,
          label: true,
          address: true,
          chainId: true,
          balances: true,
          createdAt: true,
          awaitingRate: true,
          awaitingCoin: true,
        },
        order: { createdAt: 'ASC' },
      }),
      this.rowsOf(workspaceId, asset),
      this.coins.resolve(workspaceId, [asset]),
    ]);

    const holding = result.holdings.find(item => item.asset === asset) ?? null;
    const places = placesOf(wallets, asset);
    const needsCoin = resolution.unknown.includes(asset);
    const waitingCoin = awaitingCoinRows(wallets).filter(row => row.asset.toUpperCase() === asset);
    const waitingRate = wallets
      .flatMap(wallet => wallet.awaitingRate ?? [])
      .filter(row => row.asset.toUpperCase() === asset);
    const held = holding || result.unpriced.some(item => item.asset === asset);
    // Another workspace's coin, or a ticker never held here: the same answer for both.
    if (!held && places.length + rows.length + waitingCoin.length + waitingRate.length === 0) {
      throw new NotFoundException(appError('CRYPTO_HOLDING_NOT_FOUND'));
    }

    const coinId = resolution.ids[asset] ?? null;
    // A coin without today's price draws no chart: its year is not asked for.
    const [name, { history, rateGap }] = await Promise.all([
      coinId ? this.coins.name(workspaceId, asset, coinId) : null,
      coinId && holding
        ? coinPriceHistory(
            {
              prices: this.prices,
              priceRepo: this.priceRepo,
              cache: this.cache,
              exchangeRates: this.exchangeRates,
              warn: message => this.logger.warn(message),
            },
            { workspaceId, asset, coinId, currency, todayPrice: holding.price },
          )
        : { history: { status: 'none' as const, points: [] }, rateGap: null },
    ]);

    const earned = await coinEarned(
      {
        transactions: this.transactionRepo,
        exchangeRates: this.exchangeRates,
        priceRepo: this.priceRepo,
      },
      wallets,
      { workspaceId, asset, coinId, currency },
    );
    const waiting = { coin: 0, price: 0, rate: waitingRate.length };
    // A row with no coin only because CoinGecko did not answer waits for a retry: "price".
    waiting[needsCoin ? 'coin' : 'price'] = waitingCoin.length;
    return {
      asset,
      coinId,
      name,
      currency,
      amount: places.reduce((sum, place) => addDecimals(sum, place.amount), '0'),
      holding,
      needsCoin,
      places,
      history,
      ...tradesOf(rows, wallets, asset, history.points[0]?.date),
      ...(earned ? { earned } : {}),
      ...(waiting.coin + waiting.price + waiting.rate > 0 ? { waiting } : {}),
      ...withChartRateGap(rateNotes(result), rateGap),
    };
  }

  /** The coin's transfers for its card, newest first, as the transactions list answers them. */
  transactions(workspaceId: string, asset: string, limit: number, viewer: string | null) {
    return recentTransfers(this.transactionRepo, this.walletRepo, {
      workspaceId,
      limit,
      viewer,
      asset,
    });
  }

  /** The coin's counted rows, as the cost basis reads them; a chain spam token's left out. */
  private rowsOf(workspaceId: string, asset: string): Promise<Transaction[]> {
    return onlyCounted(
      this.transactionRepo
        .createQueryBuilder('t')
        .where('t.workspaceId = :workspaceId', { workspaceId })
        .andWhere('t.cryptoWalletId IS NOT NULL')
        .andWhere('t.cryptoAsset = :asset', { asset })
        .andWhere(chainRowsOfBuiltInsOnly(asset, 't')),
      't',
    )
      .andWhere('t.cryptoAmount IS NOT NULL')
      .orderBy('t.transactionDate', 'ASC')
      .getMany();
  }
}

/** Each wallet, exchange account or manual holding with some of the coin, counted as the table counts it. */
function placesOf(wallets: CryptoWallet[], asset: string): CryptoCoinPlace[] {
  return wallets.flatMap(wallet =>
    countedBalances(wallet)
      .filter(balance => balance.asset === asset && Number(balance.amount) > 0)
      .map(balance => ({
        walletId: wallet.id,
        kind: wallet.kind,
        label: wallet.label ?? null,
        address: wallet.address ?? null,
        chainName:
          wallet.kind === CryptoWalletKind.MANUAL
            ? 'Manual'
            : (CHAIN_NAMES[wallet.chainId] ?? 'Blockchain'),
        amount: balance.amount,
      })),
  );
}

/**
 * Purchases and sales from `from` on, as the cost basis sees them: a move between the
 * workspace's own places is neither, and gas is left out (it is no sale, though it is a
 * disposal for the basis). A manual holding's cost has no real day, so it is not marked. Also
 * whether any are older than `from`: those are only in the list.
 */
function tradesOf(
  rows: Transaction[],
  wallets: CryptoWallet[],
  asset: string,
  from: string = addDays(formatDay(new Date()), -FREE_HISTORY_DAYS),
): Pick<CryptoCoinDetail, 'trades' | 'olderTrades'> {
  const withoutFees = rows.map(row => ({
    ...row,
    cryptoFeeAmount: null,
    cryptoFeeFiat: null,
  })) as Transaction[];
  const chained = wallets.filter(wallet => wallet.kind !== CryptoWalletKind.MANUAL);
  const events = lotEventsFromRows(withoutFees, chained).filter(
    event => event.asset === asset && !event.carryTo,
  );
  return {
    trades: events
      .filter(event => event.date >= from)
      .map(event => ({ date: event.date, direction: event.direction, amount: event.amount })),
    olderTrades: events.some(event => event.date < from),
  };
}

/**
 * The page's rate notes, plus USD from `gap` on when the chart lacked a rate: the chart's prices
 * come in USD, and the workspace's own currency is what the card shows them in.
 */
function withChartRateGap(
  notes: Pick<CryptoCoinDetail, 'missingRates' | 'missing'>,
  gap: string | null,
): Pick<CryptoCoinDetail, 'missingRates' | 'missing'> {
  if (gap === null) {
    return notes;
  }
  return {
    missingRates: [...new Set([...(notes.missingRates ?? []), 'USD'])].sort(),
    missing: earliestMissing(notes.missing ?? [], [gapOf('USD', gap)]),
  };
}
