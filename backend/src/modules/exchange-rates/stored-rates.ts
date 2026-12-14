import type { Logger } from '@nestjs/common';
import type { Cache } from 'cache-manager';
import type { Repository } from 'typeorm';
import type { ExchangeRate } from '../../entities/exchange-rate.entity';
import { rateTtlMs } from './exchange-rate-cache-ttl';
import { toDateOnly } from './exchange-rate-day';
import { nearestStoredQuote } from './exchange-rate-nearest';
import type { RateQuote } from './exchange-rates.service';

const FALLBACK_CACHE_TTL_MS = 3600 * 1000;

/** Provider rates already in the table (or the cache): the day's own, or the last one before it. */
export class StoredRates {
  constructor(
    private readonly exchangeRateRepository: Repository<ExchangeRate>,
    private readonly cacheManager: Cache,
    private readonly logger: Logger,
  ) {}

  async lookupStoredRate(
    normalizedFrom: string,
    normalizedTo: string,
    rateDate: string,
  ): Promise<number | null> {
    const cacheKey = `exchange_rate:${normalizedFrom}:${normalizedTo}:${rateDate}`;

    // 1. Cache
    const cached = await this.cacheManager.get<number>(cacheKey);
    if (Number(cached) > 0) return cached as number;

    // 2. Database
    const dbRate = await this.exchangeRateRepository.findOne({
      where: {
        baseCurrency: normalizedFrom,
        targetCurrency: normalizedTo,
        rateDate: new Date(rateDate),
      },
    });
    // A rate too small for its column is stored as zero, and zero would turn money into nothing.
    const stored = Number(dbRate?.rate);
    if (stored > 0) {
      await this.cacheManager.set(cacheKey, stored, rateTtlMs(isToday(rateDate)));
      return stored;
    }

    const reverseDbRate = await this.exchangeRateRepository.findOne({
      where: {
        baseCurrency: normalizedTo,
        targetCurrency: normalizedFrom,
        rateDate: new Date(rateDate),
      },
    });
    const reverseRate = Number(reverseDbRate?.rate);
    if (Number.isFinite(reverseRate) && reverseRate > 0) {
      const invertedRate = 1 / reverseRate;
      await this.cacheManager.set(cacheKey, invertedRate, rateTtlMs(isToday(rateDate)));
      return invertedRate;
    }

    return null;
  }

  /**
   * 5. Fallback: the most recent stored rate on or before `rateDate`. Cached
   * briefly so a missing day does not repeat the network lookups on every call.
   */
  async lookupEarlierRateCached(
    normalizedFrom: string,
    normalizedTo: string,
    rateDate: string,
  ): Promise<RateQuote | null> {
    const cached = await this.cacheManager.get<RateQuote>(
      this.fallbackCacheKey(normalizedFrom, normalizedTo, rateDate),
    );
    return cached ?? null;
  }

  async lookupEarlierRate(
    normalizedFrom: string,
    normalizedTo: string,
    rateDate: string,
  ): Promise<RateQuote | null> {
    const cacheKey = this.fallbackCacheKey(normalizedFrom, normalizedTo, rateDate);
    const quote = await this.findEarlierStoredRate(normalizedFrom, normalizedTo, rateDate);
    if (quote) {
      this.logger.warn(
        `Using stale rate ${normalizedFrom}→${normalizedTo} from ${quote.rateDate} for ${rateDate}`,
      );
      await this.cacheManager.set(cacheKey, quote, FALLBACK_CACHE_TTL_MS);
    }
    return quote;
  }

  private fallbackCacheKey(normalizedFrom: string, normalizedTo: string, rateDate: string): string {
    return `exchange_rate_fallback:${normalizedFrom}:${normalizedTo}:${rateDate}`;
  }

  private findEarlierStoredRate(
    normalizedFrom: string,
    normalizedTo: string,
    rateDate: string,
  ): Promise<RateQuote | null> {
    const pair = { from: normalizedFrom, to: normalizedTo };
    return nearestStoredQuote(this.exchangeRateRepository, {}, pair, rateDate);
  }
}

function isToday(dateStr: string): boolean {
  return dateStr === toDateOnly(new Date());
}
