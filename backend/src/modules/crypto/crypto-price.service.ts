import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Effect, Schema } from 'effect';
import { HttpClientResponse } from 'effect/http';
import type { Repository } from 'typeorm';
import { EffectRuntime } from '../../common/effect/effect-runtime';
import { describeHttpFailure, getWith } from '../../common/effect/http-json';
import { UnreachableHosts } from '../../common/effect/unreachable-hosts';
import { CryptoPrice } from '../../entities/crypto-price.entity';
import { requestWithRetry } from './retry.util';

const COINGECKO_BASE_URL = 'https://api.coingecko.com/api/v3';
const DAY_MS = 86_400_000;
/** How long a "no price for that day" answer stands: about one sync cycle. */
const NO_PRICE_TTL_MS = 6 * 60 * 60 * 1000;
/** `simple/price` is asked while a page loads, so it gets less time than a sync's calls. */
const PAGE_PRICE_TIMEOUT_MS = 5_000;

/**
 * How far back the free tier serves history (#692). An older date or window is
 * refused with 401 ("Public API users are limited to querying historical data
 * within the past 365 days"); a day of margin keeps a date on the edge from
 * being refused by the time the request lands.
 */
export const FREE_HISTORY_DAYS = 364;

/** The oldest moment the free tier still prices. */
export function freeHistoryFloor(now: Date = new Date()): Date {
  return new Date(now.getTime() - FREE_HISTORY_DAYS * DAY_MS);
}

/** `simple/price`: `{ ethereum: { usd: 2486.72 } }`; a coin it does not know is absent. */
const SimplePriceAnswer = Schema.Record(
  Schema.String,
  Schema.Struct({ usd: Schema.optional(Schema.Number) }),
);

/**
 * CoinGecko's free tier answers five calls a minute and then returns 429 with
 * `Retry-After: 60`. Asking for one date at a time meant a wallet with more than a
 * handful of transfer dates ran out of budget mid-sync, so `primeHistoricalPrices`
 * pulls a whole date range per asset in a single call instead.
 */
/** The provider has the price but would not serve it right now — a retry may work. */
export class PriceUnavailableError extends Error {}

/**
 * Ticker → CoinGecko id: the coins a caller may price. A chain sync passes the
 * built-in list (`COINGECKO_IDS`) and nothing else, so a token on a chain is still
 * known by its contract alone; an exchange file or a manual holding passes the
 * workspace's coins as well (`CryptoCoinsService.resolve`).
 */
export type CoinIds = Readonly<Record<string, string>>;

/** A USD price, and the day it is from when that is not today. */
export interface UsdQuote {
  price: number;
  asOf: string | null;
}

/**
 * Prices crypto assets in USD.
 *
 * Prices land in `crypto_prices`, keyed by the coin's CoinGecko id and the day, never
 * in `exchange_rates`: a ticker is no key for a coin (GEL is the lari and a coin).
 * The cache is permanent for past dates: a historical price never changes, so each
 * coin costs one API call ever.
 *
 * An asset missing from the `CoinIds` it is asked with prices as `null` rather than
 * zero, and the sync drops it. That is the spam filter: airdropped scam tokens are
 * unpriceable, and counting them at face value would invent income the user never
 * received.
 */
@Injectable()
export class CryptoPriceService {
  private readonly logger = new Logger(CryptoPriceService.name);

  /**
   * `coingeckoId:YYYY-MM-DD` the provider answered without a price, and until when that
   * answer is trusted. Short-lived on purpose: a day the provider has not priced yet
   * may be priced at the next sync, so the transfer is asked about again then.
   */
  private readonly noPriceUntil = new Map<string, number>();

  /** CoinGecko after a silent attempt: pages fall back to the last known prices for a while. */
  private readonly unreachable = new UnreachableHosts();

  constructor(
    @InjectRepository(CryptoPrice)
    private readonly priceRepo: Repository<CryptoPrice>,
    private readonly effects: EffectRuntime,
  ) {}

  /**
   * Caches every daily price the given assets had over the window, one request per
   * asset. Call this before pricing a batch of transfers: without it each distinct
   * date costs its own request and the rate limit eats the rest of the sync.
   */
  async primeHistoricalPrices(
    ids: CoinIds,
    assets: string[],
    from: Date,
    to: Date = new Date(),
  ): Promise<void> {
    const coins = [...new Set(assets.map(asset => ids[asset.toUpperCase()]))].filter(Boolean);
    // A window reaching past what the free tier serves is refused whole, which
    // left even last month's prices uncached (#692): ask only for what it serves.
    const floor = freeHistoryFloor();
    const start = from < floor ? floor : from;
    if (start >= to) {
      return;
    }

    for (const coingeckoId of coins) {
      const prices = await this.fetchPriceRange(coingeckoId, start, to);
      await this.savePrices(coingeckoId, prices);
    }
  }

  /**
   * True for a coin the price source knows on a day older than the free tier
   * serves: no price will ever come for it. Not for a token no source knows
   * (spam), nor for a recent day the source may still price.
   */
  neverPriced(ids: CoinIds, asset: string, date: Date): boolean {
    return Boolean(ids[asset.toUpperCase()]) && date < freeHistoryFloor();
  }

  /** The stored price of the day, without asking the provider; null when none is stored. */
  async storedUsdPrice(ids: CoinIds, asset: string, date: Date): Promise<number | null> {
    const coingeckoId = ids[asset.toUpperCase()];
    if (!coingeckoId) return null;
    const cached = await this.priceRepo.findOne({
      where: { coingeckoId, priceDate: toDateOnly(date) },
    });
    return cached ? Number(cached.usd) : null;
  }

  /**
   * USD price of one unit of `asset` on `date`, or null when the asset has no price
   * at all — it is absent from `ids`, the provider has no data for that
   * day, or the day is older than the free tier serves (not asked: the answer is a
   * known refusal). Throws `PriceUnavailableError` when the price exists but could
   * not be fetched (a rate limit, a refusal), so the sync stops instead of silently
   * dropping the transfer it was pricing.
   */
  async getUsdPrice(ids: CoinIds, asset: string, date: Date): Promise<number | null> {
    const coingeckoId = ids[asset.toUpperCase()];
    if (!coingeckoId) {
      return null;
    }

    const dateOnly = toDateOnly(date);
    const cached = await this.storedUsdPrice(ids, asset, date);
    if (cached !== null) {
      return cached;
    }
    const key = `${coingeckoId}:${dateOnly}`;
    if (new Date(dateOnly) < freeHistoryFloor() || (this.noPriceUntil.get(key) ?? 0) > Date.now()) {
      return null;
    }

    const price = await this.fetchHistoricalPrice(coingeckoId, dateOnly);
    if (price === null) {
      this.noPriceUntil.set(key, Date.now() + NO_PRICE_TTL_MS);
      return null;
    }

    await this.savePrice(coingeckoId, price, dateOnly);
    return price;
  }

  /** Latest USD prices for several assets in one request. Unpriceable ones are absent. */
  async getCurrentUsdPrices(ids: CoinIds, assets: string[]): Promise<Record<string, number>> {
    const quotes = await this.getCurrentUsdQuotes(ids, assets);
    return Object.fromEntries(Object.entries(quotes).map(([ticker, { price }]) => [ticker, price]));
  }

  /**
   * The same prices, each with the day it is from when it is not today's: the
   * last stored price stands in when CoinGecko fails, and an old price must not
   * read as a current one (#696).
   */
  async getCurrentUsdQuotes(ids: CoinIds, assets: string[]): Promise<Record<string, UsdQuote>> {
    const tickers = [...new Set(assets.map(asset => asset.toUpperCase()))].filter(
      ticker => ids[ticker],
    );
    const byId = await this.currentUsdQuotesById(tickers.map(ticker => ids[ticker]));
    return Object.fromEntries(
      tickers.flatMap(ticker => (byId[ids[ticker]] ? [[ticker, byId[ids[ticker]]]] : [])),
    );
  }

  /** The same, keyed by CoinGecko id: for coins no ticker names yet (a search's candidates). */
  async currentUsdQuotesById(coinIds: string[]): Promise<Record<string, UsdQuote>> {
    const coins = [...new Set(coinIds)];
    if (coins.length === 0) {
      return {};
    }
    const url = `${COINGECKO_BASE_URL}/simple/price?ids=${coins.map(encodeURIComponent).join(',')}&vs_currencies=usd`;

    try {
      const data = await this.fetchSimplePrice(url);
      if (data === null) {
        return this.getLastKnownPrices(coins);
      }

      const prices: Record<string, UsdQuote> = {};
      const today = toDateOnly(new Date());

      for (const coingeckoId of coins) {
        const price = data[coingeckoId]?.usd;
        if (typeof price === 'number' && Number.isFinite(price)) {
          prices[coingeckoId] = { price, asOf: null };
          await this.savePrice(coingeckoId, price, today);
        }
      }

      const missing = coins.filter(coingeckoId => prices[coingeckoId] === undefined);
      return { ...(await this.getLastKnownPrices(missing)), ...prices };
    } catch (error) {
      this.logger.warn(`CoinGecko simple/price failed: ${String(error)}`);
      return this.getLastKnownPrices(coins);
    }
  }

  /**
   * The `simple/price` answer, or null (logged) when CoinGecko refused or could not be
   * reached. Asked once: the free tier allows five calls a minute, and the caller
   * falls back to the last known prices.
   */
  private fetchSimplePrice(url: string): Promise<typeof SimplePriceAnswer.Type | null> {
    const logger = this.logger;
    if (this.unreachable.skips(url)) return Promise.resolve(null);
    return this.effects.run(
      getWith(
        url,
        { timeout: PAGE_PRICE_TIMEOUT_MS, headers: { accept: 'application/json' } },
        response =>
          response.status >= 200 && response.status < 300
            ? HttpClientResponse.schemaBodyJson(SimplePriceAnswer)(response)
            : Effect.sync(() => {
                logger.warn(`CoinGecko simple/price returned ${response.status}`);
                return null;
              }),
      ).pipe(
        Effect.catch(error =>
          Effect.sync(() => {
            this.unreachable.failed(url, error);
            logger.warn(`CoinGecko simple/price failed: ${describeHttpFailure(error)}`);
            return null;
          }),
        ),
      ),
    );
  }

  private async fetchHistoricalPrice(
    coingeckoId: string,
    dateOnly: string,
  ): Promise<number | null> {
    // CoinGecko's history endpoint wants DD-MM-YYYY, unlike every other date we handle.
    const [year, month, day] = dateOnly.split('-');
    const response = await this.request(
      `${COINGECKO_BASE_URL}/coins/${coingeckoId}/history?date=${day}-${month}-${year}&localization=false`,
      `history for ${coingeckoId} on ${dateOnly}`,
    );
    if (response === null) {
      return null;
    }

    const data = (await response.json()) as {
      market_data?: { current_price?: { usd?: number } };
    };
    const price = data.market_data?.current_price?.usd;
    return typeof price === 'number' && Number.isFinite(price) ? price : null;
  }

  /** Daily USD prices over the window, keyed by `YYYY-MM-DD`. */
  private async fetchPriceRange(
    coingeckoId: string,
    from: Date,
    to: Date,
  ): Promise<Map<string, number>> {
    const params = new URLSearchParams({
      vs_currency: 'usd',
      from: String(Math.floor(from.getTime() / 1000)),
      to: String(Math.floor(to.getTime() / 1000)),
    });
    const response = await this.request(
      `${COINGECKO_BASE_URL}/coins/${coingeckoId}/market_chart/range?${params.toString()}`,
      `price range for ${coingeckoId}`,
    );
    if (response === null) {
      return new Map();
    }

    const data = (await response.json()) as { prices?: [number, number][] };
    const byDate = new Map<string, number>();

    // Short windows come back hourly rather than daily, so the first point of each
    // UTC day wins and the rest of that day is ignored.
    for (const [timestamp, price] of data.prices ?? []) {
      if (!Number.isFinite(price)) {
        continue;
      }
      const dateOnly = toDateOnly(new Date(timestamp));
      if (!byDate.has(dateOnly)) {
        byDate.set(dateOnly, price);
      }
    }

    return byDate;
  }

  /**
   * Returns the response, or null when the provider genuinely has nothing for us.
   * Retries a refusal it describes as temporary and throws once the attempts run
   * out — the caller must not mistake "we could not ask" for "there is no price".
   * A 401 or 403 is a refusal to answer, not an answer, so it throws too (#692).
   */
  private request(url: string, description: string): Promise<Response | null> {
    if (this.unreachable.skips(url)) {
      return Promise.reject(
        new PriceUnavailableError(`CoinGecko ${description} skipped: it did not answer lately`),
      );
    }
    return Effect.runPromise(
      requestWithRetry(url, {}, (status, wait) =>
        this.logger.warn(
          `CoinGecko ${description} returned ${status ?? 'no response'}, retrying in ${wait}ms`,
        ),
      ).pipe(
        Effect.catchTags({
          // Any other 4xx is an answer: this coin or date has no price.
          ProviderAnswered: error =>
            error.status === 401 || error.status === 403
              ? Effect.fail(
                  new PriceUnavailableError(
                    `CoinGecko refused ${description} (HTTP ${error.status})`,
                  ),
                )
              : Effect.sync(() => {
                  this.logger.warn(`CoinGecko ${description} returned ${error.status}`);
                  return null;
                }),
          ProviderUnavailable: error => {
            if (error.status === undefined) this.unreachable.noAnswer(url);
            return Effect.fail(
              new PriceUnavailableError(
                `CoinGecko ${description} unavailable after ${error.attempts} attempt(s)` +
                  `${error.status === undefined ? '' : ` (HTTP ${error.status})`}`,
              ),
            );
          },
        }),
      ),
    );
  }

  private async savePrices(coingeckoId: string, prices: Map<string, number>): Promise<void> {
    if (prices.size === 0) {
      return;
    }

    await this.priceRepo
      .createQueryBuilder()
      .insert()
      .into(CryptoPrice)
      .values(
        [...prices].map(([priceDate, price]) => ({ coingeckoId, priceDate, usd: usdText(price) })),
      )
      .orIgnore()
      .execute();
  }

  /**
   * Fallback when CoinGecko is unreachable: the most recent price we ever stored.
   * A stale portfolio value beats a portfolio that reads as zero, as long as it
   * says from when: a price from before today carries its day.
   */
  private async getLastKnownPrices(coinIds: string[]): Promise<Record<string, UsdQuote>> {
    const prices: Record<string, UsdQuote> = {};
    const today = toDateOnly(new Date());
    for (const coingeckoId of coinIds) {
      const latest = await this.priceRepo.findOne({
        where: { coingeckoId },
        order: { priceDate: 'DESC' },
      });
      if (latest) {
        const day = storedDay(latest.priceDate);
        prices[coingeckoId] = { price: Number(latest.usd), asOf: day && day < today ? day : null };
      }
    }
    return prices;
  }

  private async savePrice(coingeckoId: string, price: number, priceDate: string): Promise<void> {
    await this.priceRepo
      .createQueryBuilder()
      .insert()
      .into(CryptoPrice)
      .values({ coingeckoId, priceDate, usd: usdText(price) })
      .orIgnore()
      .execute();
  }
}

/** A price as `numeric(38,18)` text: a tiny one prints as "1e-7", which is no decimal. */
function usdText(price: number): string {
  const text = String(price);
  return text.includes('e') ? price.toFixed(18).replace(/\.?0+$/, '') : text;
}

function toDateOnly(date: Date): string {
  return date.toISOString().split('T')[0]; // not money: market prices are kept per UTC day
}

/** A `date` column comes back as 'YYYY-MM-DD', whatever the entity's type says. */
function storedDay(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? toDateOnly(value) : String(value).slice(0, 10);
}
