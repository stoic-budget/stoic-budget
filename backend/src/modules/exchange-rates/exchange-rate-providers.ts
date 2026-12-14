import type { Logger } from '@nestjs/common';
import type { Cache } from 'cache-manager';
import { Effect, type Schema } from 'effect';
import type { Repository } from 'typeorm';
import type { EffectRuntime } from '../../common/effect/effect-runtime';
import { describeHttpFailure, getJson } from '../../common/effect/http-json';
import { UNREACHABLE_FOR_MS, UnreachableHosts } from '../../common/effect/unreachable-hosts';
import { ExchangeRate } from '../../entities/exchange-rate.entity';
import { rateTtlMs } from './exchange-rate-cache-ttl';
import { toDateOnly } from './exchange-rate-day';
import { LatestRatesResponse, PublicRatesResponse } from './exchange-rates.http';
import { baseCurrencyOfPublicUrl, publicCurrencyApiUrls, publicRateSite } from './public-rate-urls';

/**
 * The outside rate sources: exchangerate-api (with a key) and the public
 * currency-api mirrors. Whatever they answer is stored and cached here.
 */
export class ExchangeRateProviders {
  private readonly apiBaseUrl = 'https://v6.exchangerate-api.com/v6';
  /** A host that did not answer is not asked again for a while: pages wait on these lookups. */
  private readonly unreachable = new UnreachableHosts(UNREACHABLE_FOR_MS, publicRateSite);

  constructor(
    private readonly exchangeRateRepository: Repository<ExchangeRate>,
    private readonly cacheManager: Cache,
    private readonly effects: EffectRuntime,
    private readonly logger: Logger,
    private readonly apiKey: string | undefined,
  ) {}

  async fetchRate(
    normalizedFrom: string,
    normalizedTo: string,
    rateDate: string,
  ): Promise<number | null> {
    const cacheKey = `exchange_rate:${normalizedFrom}:${normalizedTo}:${rateDate}`;

    // 3. Try to compute via USD base (e.g., EUR→KZT = (1/USD→EUR) * USD→KZT)
    if (normalizedFrom !== 'USD' && normalizedTo !== 'USD') {
      const rateFromUsd = await this.getRateFromApi('USD', normalizedFrom, rateDate);
      const rateToUsd = await this.getRateFromApi('USD', normalizedTo, rateDate);
      if (rateFromUsd && rateToUsd) {
        const crossRate = rateToUsd / rateFromUsd;
        await this.saveRate(normalizedFrom, normalizedTo, crossRate, rateDate, 'computed');
        await this.cacheManager.set(cacheKey, crossRate, rateTtlMs(isToday(rateDate)));
        return crossRate;
      }
    }

    // 4. External API (direct)
    const apiRate = await this.getRateFromApi(normalizedFrom, normalizedTo, rateDate);
    if (apiRate) {
      await this.saveRate(normalizedFrom, normalizedTo, apiRate, rateDate, 'exchangerate-api');
      await this.cacheManager.set(cacheKey, apiRate, rateTtlMs(isToday(rateDate)));
      return apiRate;
    }

    const publicApiRate = await this.getRateFromPublicApi(normalizedFrom, normalizedTo, rateDate);
    if (publicApiRate) {
      await this.saveRate(normalizedFrom, normalizedTo, publicApiRate, rateDate, 'currency-api');
      await this.cacheManager.set(cacheKey, publicApiRate, rateTtlMs(isToday(rateDate)));
      return publicApiRate;
    }

    return null;
  }

  async fetchAndCacheRates(baseCurrency = 'USD'): Promise<void> {
    if (!this.apiKey) {
      this.logger.debug('EXCHANGE_RATE_API_KEY not set, skipping rate fetch');
      return;
    }

    try {
      const base = baseCurrency.toUpperCase();
      const data = await this.fetchJson(this.latestRatesUrl(base), LatestRatesResponse);
      if (!data) {
        return;
      }

      if (data.result !== 'success') {
        this.logger.warn('Exchange rate API response was not successful');
        return;
      }

      const today = toDateOnly(new Date());

      for (const [target, rate] of Object.entries(data.conversion_rates)) {
        await this.saveRate(base, target, rate, today, 'exchangerate-api');
      }

      this.logger.log(
        `Fetched and cached ${Object.keys(data.conversion_rates).length} rates for ${base}`,
      );
    } catch (error) {
      this.logger.error('Failed to fetch exchange rates', error);
    }
  }

  private async getRateFromApi(from: string, to: string, rateDate: string): Promise<number | null> {
    // Only the latest rates are on our tier (the historical endpoint needs a
    // higher one), and storing them under a past date would fix a wrong rate
    // there for good: saveRate never overwrites.
    if (!(this.apiKey && isToday(rateDate))) {
      return null;
    }

    try {
      const data = await this.fetchJson(this.latestRatesUrl(from), LatestRatesResponse);
      if (data?.result !== 'success' || !data.conversion_rates[to]) {
        return null;
      }

      const rate = data.conversion_rates[to];
      // Cache all rates from this response to avoid repeated API calls
      for (const [target, targetRate] of Object.entries(data.conversion_rates)) {
        await this.saveRate(from, target, targetRate, rateDate, 'exchangerate-api').catch(() => {});
      }

      return rate;
    } catch {
      return null;
    }
  }

  private async getRateFromPublicApi(
    from: string,
    to: string,
    rateDate: string,
  ): Promise<number | null> {
    for (const url of publicCurrencyApiUrls(from, rateDate, isToday(rateDate))) {
      const rate = await this.fetchPublicCurrencyRate(url, to);
      if (rate) {
        return rate;
      }
    }
    return null;
  }

  private async fetchPublicCurrencyRate(url: string, to: string): Promise<number | null> {
    try {
      const data = await this.fetchJson(url, PublicRatesResponse);
      if (!data) {
        return null;
      }
      const targetKey = to.toLowerCase();
      const baseKey = baseCurrencyOfPublicUrl(url);
      const rates = baseKey ? data[baseKey] : undefined;
      const rate =
        rates && typeof rates === 'object' && !Array.isArray(rates)
          ? (rates as Record<string, unknown>)[targetKey]
          : data[targetKey];
      return typeof rate === 'number' && Number.isFinite(rate) ? rate : null;
    } catch {
      return null;
    }
  }

  private latestRatesUrl(base: string): string {
    return `${this.apiBaseUrl}/${this.apiKey}/latest/${base}`;
  }

  /**
   * A provider's decoded answer, or null when there is none worth using. The
   * reason is logged without the URL, which carries the API key.
   */
  private fetchJson<A>(url: string, schema: Schema.Codec<A, unknown>): Promise<A | null> {
    const host = new URL(url).host;
    if (this.unreachable.skips(url)) return Promise.resolve(null);
    return this.effects.run(
      getJson(url, schema, { timeout: '3 seconds' }).pipe(
        Effect.catch(error =>
          Effect.sync(() => {
            this.unreachable.failed(url, error);
            this.logger.warn(
              `Exchange rate request to ${host} failed: ${describeHttpFailure(error)}`,
            );
            return null;
          }),
        ),
      ),
    );
  }

  private async saveRate(
    from: string,
    to: string,
    rate: number,
    rateDate: string | Date,
    source: string,
  ): Promise<void> {
    const dateStr = typeof rateDate === 'string' ? rateDate : toDateOnly(rateDate);
    await this.exchangeRateRepository
      .createQueryBuilder()
      .insert()
      .into(ExchangeRate)
      .values({
        baseCurrency: from,
        targetCurrency: to,
        rate,
        rateDate: new Date(dateStr),
        source,
      })
      .orIgnore()
      .execute();
  }
}

function isToday(dateStr: string): boolean {
  return dateStr === toDateOnly(new Date());
}
