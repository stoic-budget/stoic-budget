import { CACHE_MANAGER } from '@nestjs/cache-manager';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Cache } from 'cache-manager';
import { In, type Repository } from 'typeorm';
import { EffectRuntime } from '../../common/effect/effect-runtime';
import { UnreachableHosts } from '../../common/effect/unreachable-hosts';
import { appError } from '../../common/errors/app-error';
import type { CryptoCoinCandidate, CryptoCoinSearchResult } from '../../contracts';
import { WorkspaceCoin } from '../../entities/workspace-coin.entity';
import { COINGECKO_IDS } from './crypto.constants';
import { CoinGeckoCoins, type GeckoCoin } from './crypto-coin-gecko';
import { tickerInUse } from './crypto-coin-in-use';
import { CryptoPriceService } from './crypto-price.service';

/** The top 250 changes slowly; one request a day keeps the free tier for prices. */
const TOP_TTL_MS = 24 * 60 * 60 * 1000;
/** The last list that came, for a day CoinGecko does not answer. */
const LAST_TOP_TTL_MS = 30 * TOP_TTL_MS;
const TOP_KEY = 'crypto-coins:top250:v1';
const LAST_TOP_KEY = 'crypto-coins:top250:last:v1';

export interface CoinResolution {
  /** Ticker → CoinGecko id, for every ticker a coin is known for. */
  ids: Record<string, string>;
  /** No coin for these: none or several in the top 250, and none chosen. The user picks one. */
  unknown: string[];
  /** Not known now: the top 250 could not be read. Asked again later, not the user. */
  pending: string[];
}

/**
 * Which coin a ticker means. In this order:
 * 1. the built-in list (`COINGECKO_IDS`), which no workspace can change;
 * 2. the workspace's own coins (`workspace_coins`), chosen or saved before;
 * 3. the CoinGecko top 250, only when exactly one coin there has the ticker.
 *
 * Anything else is asked, never guessed: CoinGecko's search answers TON with only
 * Tokamak Network, which is not the coin a TON holder owns. A match from the top 250
 * is saved to the workspace on a write, so rows booked at one coin never become
 * another when the top 250 changes.
 */
@Injectable()
export class CryptoCoinsService {
  private readonly logger = new Logger(CryptoCoinsService.name);
  private readonly gecko: CoinGeckoCoins;

  constructor(
    @InjectRepository(WorkspaceCoin)
    private readonly coinRepo: Repository<WorkspaceCoin>,
    @Inject(CACHE_MANAGER)
    private readonly cacheManager: Cache,
    private readonly priceService: CryptoPriceService,
    effects: EffectRuntime,
  ) {
    this.gecko = new CoinGeckoCoins(effects, new UnreachableHosts(), message =>
      this.logger.warn(message),
    );
  }

  /**
   * The coins `tickers` mean in the workspace. `save` stores what the top 250 matched; only a
   * write passes it (an import, a retry, a portfolio snapshot), never a page that reads.
   */
  async resolve(
    workspaceId: string,
    tickers: string[],
    { save = false }: { save?: boolean } = {},
  ): Promise<CoinResolution> {
    const wanted = [...new Set(tickers.map(ticker => ticker.toUpperCase()))];
    const ids: Record<string, string> = {};
    for (const ticker of wanted) {
      if (COINGECKO_IDS[ticker]) ids[ticker] = COINGECKO_IDS[ticker];
    }
    let rest = wanted.filter(ticker => !ids[ticker]);
    if (rest.length === 0) return { ids, unknown: [], pending: [] };

    for (const coin of await this.coinRepo.find({ where: { workspaceId, ticker: In(rest) } })) {
      ids[coin.ticker] = coin.coingeckoId;
    }
    rest = rest.filter(ticker => !ids[ticker]);
    if (rest.length === 0) return { ids, unknown: [], pending: [] };

    const top = await this.topCoins();
    if (top === 'unavailable') return { ids, unknown: [], pending: rest };
    const unknown: string[] = [];
    for (const ticker of rest) {
      const matches = top.filter(coin => coin.symbol === ticker);
      if (matches.length !== 1) {
        unknown.push(ticker);
        continue;
      }
      ids[ticker] = save ? await this.saveMatch(workspaceId, matches[0]) : matches[0].id;
    }
    return { ids, unknown, pending: [] };
  }

  /** The coins a ticker may mean, for the user to pick from: the top 250 first, then the search. */
  async search(workspaceId: string, rawTicker: string): Promise<CryptoCoinSearchResult> {
    const ticker = rawTicker.toUpperCase();
    const chosen = await this.coinRepo.findOne({ where: { workspaceId, ticker } });
    const [top, found] = await Promise.all([this.topCoins(), this.gecko.search(ticker)]);
    if (top === 'unavailable' && (found === 'unavailable' || found === null)) {
      throw new ServiceUnavailableException(appError('CRYPTO_COIN_LOOKUP_UNAVAILABLE'));
    }
    const byId = new Map<string, GeckoCoin>();
    for (const coin of top === 'unavailable' ? [] : top.filter(c => c.symbol === ticker)) {
      byId.set(coin.id, coin);
    }
    for (const coin of found === 'unavailable' || found === null ? [] : found) {
      if (!byId.has(coin.id)) byId.set(coin.id, coin);
    }
    const unpriced = [...byId.values()].filter(coin => coin.usdPrice === null).map(c => c.id);
    const quotes = await this.priceService.currentUsdQuotesById(unpriced);
    const candidates: CryptoCoinCandidate[] = [...byId.values()]
      .map(coin => ({ ...coin, usdPrice: coin.usdPrice ?? quotes[coin.id]?.price ?? null }))
      .sort((a, b) => (a.marketCapRank ?? Infinity) - (b.marketCapRank ?? Infinity))
      .slice(0, 20);
    return {
      ticker,
      builtIn: Boolean(COINGECKO_IDS[ticker]),
      chosen: chosen ? { id: chosen.coingeckoId, name: chosen.name } : null,
      candidates,
    };
  }

  /**
   * Makes `coingeckoId` the coin `ticker` means in the workspace. The coin must carry the
   * ticker, unless `tickerDiffers` is exactly true (a renamed coin the person confirmed);
   * that skips the symbol check and nothing else. A coin already chosen or saved may be
   * replaced only while nothing in the workspace is booked at it; a built-in ticker never.
   */
  async choose(
    workspaceId: string,
    rawTicker: string,
    coingeckoId: string,
    tickerDiffers = false,
  ): Promise<{ coin: WorkspaceCoin; before: WorkspaceCoin | null; symbol: string }> {
    const ticker = rawTicker.toUpperCase();
    if (COINGECKO_IDS[ticker]) {
      throw new ConflictException(appError('CRYPTO_COIN_BUILT_IN'));
    }
    const coin = await this.gecko.coin(coingeckoId);
    if (coin === 'unavailable') {
      throw new ServiceUnavailableException(appError('CRYPTO_COIN_LOOKUP_UNAVAILABLE'));
    }
    if (coin === null) throw new BadRequestException(appError('CRYPTO_COIN_NOT_FOUND'));
    if (coin.symbol !== ticker && tickerDiffers !== true) {
      throw new BadRequestException(
        appError('CRYPTO_COIN_TICKER_MISMATCH', { name: coin.name, symbol: coin.symbol }),
      );
    }
    const symbol = coin.symbol;

    return this.coinRepo.manager.transaction(async manager => {
      const repo = manager.getRepository(WorkspaceCoin);
      const before = await repo.findOne({
        where: { workspaceId, ticker },
        lock: { mode: 'pessimistic_write' },
      });
      if (before?.coingeckoId === coin.id) return { coin: before, before, symbol };
      if (before && (await tickerInUse(manager, workspaceId, ticker))) {
        throw new ConflictException(appError('CRYPTO_COIN_IN_USE'));
      }
      const previous = before ? { ...before } : null;
      const saved = await repo.save(
        before
          ? Object.assign(before, { coingeckoId: coin.id, name: coin.name })
          : repo.create({ workspaceId, ticker, coingeckoId: coin.id, name: coin.name }),
      );
      return { coin: saved, before: previous, symbol };
    });
  }

  /** Stores the top 250's match; a coin another write saved first wins. */
  private async saveMatch(workspaceId: string, coin: GeckoCoin): Promise<string> {
    await this.coinRepo
      .createQueryBuilder()
      .insert()
      .into(WorkspaceCoin)
      .values({ workspaceId, ticker: coin.symbol, coingeckoId: coin.id, name: coin.name })
      .orIgnore()
      .execute();
    const stored = await this.coinRepo.findOne({ where: { workspaceId, ticker: coin.symbol } });
    return stored?.coingeckoId ?? coin.id;
  }

  /** The top 250, a day old at most; the last list that came when CoinGecko does not answer. */
  private async topCoins(): Promise<GeckoCoin[] | 'unavailable'> {
    const cached = await this.cached(TOP_KEY);
    if (cached) return cached;
    const fresh = await this.gecko.top();
    if (fresh && fresh !== 'unavailable' && fresh.length > 0) {
      await this.store(TOP_KEY, fresh, TOP_TTL_MS);
      await this.store(LAST_TOP_KEY, fresh, LAST_TOP_TTL_MS);
      return fresh;
    }
    return (await this.cached(LAST_TOP_KEY)) ?? 'unavailable';
  }

  private async cached(key: string): Promise<GeckoCoin[] | null> {
    try {
      return (await this.cacheManager.get<GeckoCoin[]>(key)) ?? null;
    } catch {
      return null;
    }
  }

  private async store(key: string, coins: GeckoCoin[], ttlMs: number): Promise<void> {
    try {
      await this.cacheManager.set(key, coins, ttlMs);
    } catch {
      // A cache outage costs one more request to CoinGecko, nothing else.
    }
  }
}
