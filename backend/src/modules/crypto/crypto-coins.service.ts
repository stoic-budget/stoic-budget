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
import { CoinLists } from './crypto-coin-lists';
import { BUILT_IN_COIN_NAMES } from './crypto-coin-names';
import { CryptoPriceService } from './crypto-price.service';

/**
 * Tickers exchanges still use for a coin CoinGecko renamed, while another coin took the old
 * ticker there: never matched from the top 250, always asked. The exchanges' TON is Toncoin,
 * which CoinGecko lists as GRAM (id `the-open-network`); its only TON is Tokamak Network.
 * Add a ticker only once the rename is checked on CoinGecko.
 */
export const RENAMED_TICKERS: ReadonlySet<string> = new Set(['TON']);

export interface CoinResolution {
  /** Ticker → CoinGecko id, for every ticker a coin is known for. */
  ids: Record<string, string>;
  /** No coin for these: none or several in the top 250, and none chosen. The user picks one. */
  unknown: string[];
  /** Not known now: the top 250 could not be read. Asked again later, not the user. */
  pending: string[];
  /** Matched by this call from the one coin in the top 250 with the ticker. */
  matched: Array<{ ticker: string; coingeckoId: string; name: string }>;
}

/**
 * Which coin a ticker means. In this order:
 * 1. the built-in list (`COINGECKO_IDS`), which no workspace can change;
 * 2. the workspace's own coins (`workspace_coins`), chosen or saved before;
 * 3. the CoinGecko top 250, only when exactly one coin there has the ticker.
 *
 * Anything else is asked, never guessed: CoinGecko's search answers TON with only
 * Tokamak Network, which is not the coin a TON holder owns, and a ticker in
 * `RENAMED_TICKERS` is asked even when the top 250 has one coin for it. A match from the
 * top 250 is saved to the workspace on a write, so rows booked at one coin never become
 * another when the top 250 changes.
 */
@Injectable()
export class CryptoCoinsService {
  private readonly logger = new Logger(CryptoCoinsService.name);
  private readonly gecko: CoinGeckoCoins;
  private readonly lists: CoinLists;

  constructor(
    @InjectRepository(WorkspaceCoin)
    private readonly coinRepo: Repository<WorkspaceCoin>,
    @Inject(CACHE_MANAGER)
    cacheManager: Cache,
    private readonly priceService: CryptoPriceService,
    effects: EffectRuntime,
  ) {
    this.gecko = new CoinGeckoCoins(effects, new UnreachableHosts(), message =>
      this.logger.warn(message),
    );
    this.lists = new CoinLists(this.gecko, cacheManager);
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
    if (rest.length === 0) return { ids, unknown: [], pending: [], matched: [] };

    for (const coin of await this.coinRepo.find({ where: { workspaceId, ticker: In(rest) } })) {
      ids[coin.ticker] = coin.coingeckoId;
    }
    rest = rest.filter(ticker => !ids[ticker]);
    if (rest.length === 0) return { ids, unknown: [], pending: [], matched: [] };

    // A renamed ticker is asked whatever the top 250 says, and needs no list to be asked.
    const unknown = rest.filter(ticker => RENAMED_TICKERS.has(ticker));
    rest = rest.filter(ticker => !RENAMED_TICKERS.has(ticker));
    if (rest.length === 0) return { ids, unknown, pending: [], matched: [] };
    const top = await this.lists.top();
    if (top === 'unavailable') return { ids, unknown, pending: rest, matched: [] };
    const matched: CoinResolution['matched'] = [];
    for (const ticker of rest) {
      const matches = top.filter(coin => coin.symbol === ticker);
      if (matches.length !== 1) {
        unknown.push(ticker);
        continue;
      }
      if (!save) {
        ids[ticker] = matches[0].id;
        continue;
      }
      const stored = await this.saveMatch(workspaceId, matches[0]);
      ids[ticker] = stored.coingeckoId;
      matched.push({ ticker, coingeckoId: stored.coingeckoId, name: stored.name });
    }
    return { ids, unknown, pending: [], matched };
  }

  /**
   * CoinGecko's name for the coin `ticker` is priced as here, or null when it is not known:
   * the built-in list's, then the one saved with the workspace's coin, then the top 250's
   * (a match read but not saved yet). Never guessed from another coin with the ticker.
   */
  async name(workspaceId: string, ticker: string, coingeckoId: string): Promise<string | null> {
    if (COINGECKO_IDS[ticker] === coingeckoId) return BUILT_IN_COIN_NAMES[ticker] ?? null;
    const saved = await this.coinRepo.findOne({ where: { workspaceId, ticker } });
    if (saved) return saved.coingeckoId === coingeckoId ? saved.name : null;
    const top = await this.lists.top();
    return top === 'unavailable' ? null : (top.find(coin => coin.id === coingeckoId)?.name ?? null);
  }

  /**
   * The coins a ticker may mean, for the user to pick from: the top 250 first, then the
   * search. With `name`, the coins whose name matches it, whatever their ticker: how a
   * renamed coin is found.
   */
  async search(
    workspaceId: string,
    rawTicker: string,
    name?: string,
  ): Promise<CryptoCoinSearchResult> {
    const ticker = rawTicker.toUpperCase();
    const chosen = await this.coinRepo.findOne({ where: { workspaceId, ticker } });
    const [top, found]: [GeckoCoin[] | 'unavailable', GeckoCoin[] | 'unavailable'] = name
      ? ['unavailable', await this.lists.searchName(name)]
      : await Promise.all([this.lists.top(), this.lists.searchTicker(ticker)]);
    if (top === 'unavailable' && (found === 'unavailable' || (found.length === 0 && !name))) {
      throw new ServiceUnavailableException(appError('CRYPTO_COIN_LOOKUP_UNAVAILABLE'));
    }
    const byId = new Map<string, GeckoCoin>();
    for (const coin of top === 'unavailable' ? [] : top.filter(c => c.symbol === ticker)) {
      byId.set(coin.id, coin);
    }
    for (const coin of found === 'unavailable' ? [] : found) {
      if (!byId.has(coin.id)) byId.set(coin.id, coin);
    }
    const unpriced = [...byId.values()].filter(coin => coin.usdPrice === null).map(c => c.id);
    const quotes = await this.priceService.currentUsdQuotesById(unpriced);
    const candidates: CryptoCoinCandidate[] = [...byId.values()]
      .map(({ image: _image, ...coin }) => ({
        ...coin,
        usdPrice: coin.usdPrice ?? quotes[coin.id]?.price ?? null,
      }))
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
  private async saveMatch(
    workspaceId: string,
    coin: GeckoCoin,
  ): Promise<{ coingeckoId: string; name: string }> {
    await this.coinRepo
      .createQueryBuilder()
      .insert()
      .into(WorkspaceCoin)
      .values({ workspaceId, ticker: coin.symbol, coingeckoId: coin.id, name: coin.name })
      .orIgnore()
      .execute();
    const stored = await this.coinRepo.findOne({ where: { workspaceId, ticker: coin.symbol } });
    return stored ?? { coingeckoId: coin.id, name: coin.name };
  }
}
