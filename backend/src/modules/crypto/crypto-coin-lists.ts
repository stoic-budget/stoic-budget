import type { Cache } from 'cache-manager';
import {
  type CoinGeckoCoins,
  coinImageKey,
  type GeckoCoin,
  type Lookup,
} from './crypto-coin-gecko';

/** A search's coins, none being an empty list; or "not now". */
type Found = GeckoCoin[] | 'unavailable';

/** The top 250 changes slowly; one request a day keeps the free tier for prices. */
const TOP_TTL_MS = 24 * 60 * 60 * 1000;
/** The last list that came, for a day CoinGecko does not answer. */
const LAST_TOP_TTL_MS = 30 * TOP_TTL_MS;
/**
 * After CoinGecko refused the top 250, it is not asked again for this long: a page read
 * would otherwise spend one of the free tier's few calls a minute on every load.
 */
const REFUSED_TTL_MS = 5 * 60 * 1000;
/** A search answer: coins are listed and renamed over days, not minutes. */
const SEARCH_TTL_MS = 60 * 60 * 1000;
/** A logo's address, read off a list the coin was in, so its icon costs no API call. */
const IMAGE_TTL_MS = 30 * TOP_TTL_MS;

const TOP_KEY = 'crypto-coins:top250:v1';
const LAST_TOP_KEY = 'crypto-coins:top250:last:v1';
const REFUSED_KEY = 'crypto-coins:top250:refused:v1';
const searchKey = (kind: 'ticker' | 'name', query: string) =>
  `crypto-coins:search:${kind}:v1:${encodeURIComponent(query.trim().toLowerCase())}`;

/**
 * CoinGecko's coin lists with a cache in front of each, so the free tier (about five calls
 * a minute, shared with prices) is spent on prices: the top 250 once a day, a search once an
 * hour per query, and a refusal remembered for a few minutes.
 */
export class CoinLists {
  constructor(
    private readonly gecko: CoinGeckoCoins,
    private readonly cache: Cache,
  ) {}

  /** The top 250, a day old at most; the last list that came when CoinGecko does not answer. */
  async top(): Promise<GeckoCoin[] | 'unavailable'> {
    const cached = await this.read<GeckoCoin[]>(TOP_KEY);
    if (cached) return cached;
    if (!(await this.read<boolean>(REFUSED_KEY))) {
      const fresh = await this.gecko.top();
      if (fresh && fresh !== 'unavailable' && fresh.length > 0) {
        await this.write(TOP_KEY, fresh, TOP_TTL_MS);
        await this.write(LAST_TOP_KEY, fresh, LAST_TOP_TTL_MS);
        await this.keepImages(fresh);
        return fresh;
      }
      await this.write(REFUSED_KEY, true, REFUSED_TTL_MS);
    }
    return (await this.read<GeckoCoin[]>(LAST_TOP_KEY)) ?? 'unavailable';
  }

  /** Coins whose ticker is exactly `ticker`. */
  searchTicker(ticker: string): Promise<Found> {
    return this.searched('ticker', ticker, () => this.gecko.search(ticker));
  }

  /** Coins whose name matches `name`, whatever their ticker. */
  searchName(name: string): Promise<Found> {
    return this.searched('name', name, () => this.gecko.searchByName(name));
  }

  private async searched(
    kind: 'ticker' | 'name',
    query: string,
    ask: () => Promise<Lookup<GeckoCoin[]>>,
  ): Promise<Found> {
    const key = searchKey(kind, query);
    const cached = await this.read<GeckoCoin[]>(key);
    if (cached) return cached;
    const answer = await ask();
    // A refusal is not kept: the next search may be answered.
    if (answer === 'unavailable') return answer;
    // "None" (404) and an empty list are one answer, now and from the cache.
    const found = answer ?? [];
    await this.write(key, found, SEARCH_TTL_MS);
    await this.keepImages(found);
    return found;
  }

  private async keepImages(coins: GeckoCoin[]): Promise<void> {
    await Promise.all(
      coins.flatMap(coin =>
        coin.image ? [this.write(coinImageKey(coin.id), coin.image, IMAGE_TTL_MS)] : [],
      ),
    );
  }

  private async read<T>(key: string): Promise<T | null> {
    try {
      return (await this.cache.get<T>(key)) ?? null;
    } catch {
      return null;
    }
  }

  private async write(key: string, value: unknown, ttlMs: number): Promise<void> {
    try {
      await this.cache.set(key, value, ttlMs);
    } catch {
      // A cache outage costs one more request to CoinGecko, nothing else.
    }
  }
}
