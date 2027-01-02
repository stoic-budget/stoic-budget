import type { Cache } from 'cache-manager';
import { Between, type Repository } from 'typeorm';
import { addDays, formatDay, parseDay, toDay } from '../../common/recurrence/date-only';
import type { CryptoCoinDetail } from '../../contracts';
import type { CryptoPrice } from '../../entities/crypto-price.entity';
import { loadDayRangeConverter, wasLeftOut } from '../exchange-rates/day-converter';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { roundPrice } from './crypto-holding-gain';
import { type CryptoPriceService, FREE_HISTORY_DAYS } from './crypto-price.service';

/** The chart's year: today and the days before it the free tier still serves. */
const WINDOW_DAYS = FREE_HISTORY_DAYS;
/** A coin whose history came today is not asked again before tomorrow. */
const LOADED_TTL_MS = 24 * 60 * 60 * 1000;
/** After a refusal, opening the card again does not spend another of the few calls a minute. */
const REFUSED_TTL_MS = 5 * 60 * 1000;
/**
 * How long the card waits for CoinGecko: a silent one holds a request for up to a minute
 * (three 20 s attempts). The request goes on in the background and stores what comes.
 */
export const HISTORY_WAIT_MS = 8_000;

const loadedKey = (coinId: string, day: string) => `crypto-coin-history:loaded:v1:${coinId}:${day}`;
const refusedKey = (coinId: string) => `crypto-coin-history:refused:v1:${coinId}`;

export interface CoinHistoryDeps {
  prices: Pick<CryptoPriceService, 'primeHistoricalPrices'>;
  priceRepo: Repository<CryptoPrice>;
  cache: Cache;
  exchangeRates: ExchangeRatesService;
  warn: (message: string) => void;
}

type History = CryptoCoinDetail['history'];

/** The history, and the first day whose stored USD price had no rate to `currency`. */
export interface CoinHistory {
  history: History;
  rateGap: string | null;
}

/**
 * A coin's price over the last year, a point a day, in `currency`. Read from the stored
 * `crypto_prices`; CoinGecko is asked only from the first day missing, once a day per coin,
 * and never longer than `HISTORY_WAIT_MS`. A day without a USD price or without a rate to
 * `currency` is null: a gap, never zero, and the first such rate gap is named so the card can
 * say which rate is missing. `todayPrice` (the holdings row's own price, already in
 * `currency`) stands for today: the stored one is the first price saved today, not the latest.
 */
export async function coinPriceHistory(
  deps: CoinHistoryDeps,
  query: {
    workspaceId: string;
    asset: string;
    coinId: string;
    currency: string;
    todayPrice: number | null;
  },
  now: Date = new Date(),
): Promise<CoinHistory> {
  const today = formatDay(now);
  const from = addDays(today, -WINDOW_DAYS);
  let stored = await storedPrices(deps.priceRepo, query.coinId, from, today);
  const loaded = await ensureLoaded(deps, query, stored, from, now);
  if (loaded === 'fetched') {
    stored = await storedPrices(deps.priceRepo, query.coinId, from, today);
  }

  const days = Array.from({ length: WINDOW_DAYS + 1 }, (_, index) => addDays(from, index));
  const convert = await loadDayRangeConverter(
    deps.exchangeRates,
    query.currency,
    days.map(day => ({ currency: 'USD', day })),
    query.workspaceId,
  );
  let rateGap: string | null = null;
  const points = days.map(date => {
    if (date === today && query.todayPrice !== null) {
      return { date, price: query.todayPrice };
    }
    const usd = stored.get(date);
    if (usd === undefined) {
      return { date, price: null };
    }
    const price = convert(usd, 'USD', date);
    if (!wasLeftOut(convert, { amount: usd, currency: 'USD' }, price)) {
      return { date, price: roundPrice(price) };
    }
    rateGap ??= date;
    return { date, price: null };
  });
  const status = loaded === 'unavailable' ? 'unavailable' : 'ready';
  return { history: { status, points }, rateGap };
}

/** The stored USD prices of the coin in the window, by day. */
async function storedPrices(
  repo: Repository<CryptoPrice>,
  coingeckoId: string,
  from: string,
  to: string,
): Promise<Map<string, number>> {
  const rows = await repo.find({ where: { coingeckoId, priceDate: Between(from, to) } });
  return new Map(rows.map(row => [toDay(row.priceDate), Number(row.usd)]));
}

/**
 * Asks CoinGecko for the days the store lacks, from the first missing one up to now: one
 * request. Not when nothing before today is missing, when the coin was asked today already,
 * or when it was refused a few minutes ago.
 */
async function ensureLoaded(
  deps: CoinHistoryDeps,
  query: { asset: string; coinId: string },
  stored: Map<string, number>,
  from: string,
  now: Date,
): Promise<'complete' | 'fetched' | 'unavailable'> {
  const today = formatDay(now);
  let gap: string | null = null;
  for (let day = from; day < today; day = addDays(day, 1)) {
    if (!stored.has(day)) {
      gap = day;
      break;
    }
  }
  if (gap === null) {
    return 'complete';
  }
  // Checked before the cache, and kept a moment after it ends: a request must not be sent twice.
  let loading = inFlight.get(query.coinId);
  if (!loading) {
    if (await read(deps.cache, loadedKey(query.coinId, today))) {
      return 'complete';
    }
    if (await read(deps.cache, refusedKey(query.coinId))) {
      return 'unavailable';
    }
    loading = inFlight.get(query.coinId) ?? load(deps, query, gap, now);
  }
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<'unavailable'>(resolve => {
    timer = setTimeout(() => resolve('unavailable'), HISTORY_WAIT_MS);
  });
  try {
    return await Promise.race([loading, late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The coin's history request still running in this process: a second card opened meanwhile, or
 * the same card reopened after the wait ran out, waits for it instead of spending another call.
 */
const inFlight = new Map<string, Promise<'fetched' | 'unavailable'>>();
/** How long a finished request still answers for its coin. */
const SETTLED_KEEP_MS = 30_000;

/**
 * One request from `gap` to now. Any failure (a refusal, a page that is not JSON, a store
 * error) leaves the card without history for a few minutes: the card itself still opens.
 */
function load(
  deps: CoinHistoryDeps,
  query: { asset: string; coinId: string },
  gap: string,
  now: Date,
): Promise<'fetched' | 'unavailable'> {
  const today = formatDay(now);
  const loading = deps.prices
    .primeHistoricalPrices({ [query.asset]: query.coinId }, [query.asset], parseDay(gap), now)
    .then(
      async () => {
        await write(deps.cache, loadedKey(query.coinId, today), LOADED_TTL_MS);
        return 'fetched' as const;
      },
      async (error: unknown) => {
        const reason = error instanceof Error ? error.message : String(error);
        deps.warn(`Coin card: no price history for ${query.coinId} now: ${reason}`);
        await write(deps.cache, refusedKey(query.coinId), REFUSED_TTL_MS);
        return 'unavailable' as const;
      },
    )
    .finally(() => {
      // Kept a moment after it ends, so a card that read the cache just before the answer was
      // written joins it instead of asking again; then forgotten, so a later open asks anew.
      setTimeout(() => {
        if (inFlight.get(query.coinId) === loading) {
          inFlight.delete(query.coinId);
        }
      }, SETTLED_KEEP_MS).unref();
    });
  inFlight.set(query.coinId, loading);
  return loading;
}

async function read(cache: Cache, key: string): Promise<boolean> {
  try {
    return Boolean(await cache.get(key));
  } catch {
    return false;
  }
}

async function write(cache: Cache, key: string, ttlMs: number): Promise<void> {
  try {
    await cache.set(key, true, ttlMs);
  } catch {
    // A cache outage costs one more request to CoinGecko, nothing else.
  }
}
