import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import type { Cache } from 'cache-manager';
import { Repository } from 'typeorm';
import { EffectRuntime } from '../../common/effect/effect-runtime';
import { clockToday } from '../../common/utils/workspace-clock.util';
import { loadCurrency, loadWorkspaceTimeZone } from '../../common/utils/workspace-time-zone.util';
import { ExchangeRate } from '../../entities/exchange-rate.entity';
import { Transaction } from '../../entities/transaction.entity';
import { Workspace } from '../../entities/workspace.entity';
import { WorkspaceExchangeRate } from '../../entities/workspace-exchange-rate.entity';
import { type CurrencyCoverage, currencyCoverage } from './exchange-rate-coverage';
import { collectRateQuotes, foldRateCurve, type RatePoint } from './exchange-rate-curve';
import { toDateOnly, workspaceRateDay } from './exchange-rate-day';
import { closestQuote } from './exchange-rate-nearest';
import { ExchangeRateProviders } from './exchange-rate-providers';
import { ManualRates } from './manual-rates';
import { noRate } from './rate-lookup';
import { StoredRates } from './stored-rates';

/**
 * A rate and the day it was quoted for. `stale` marks a rate borrowed from an
 * earlier day because none was found for the requested one.
 */
export interface RateQuote {
  rate: number;
  rateDate: string;
  stale: boolean;
}

export interface RateQuoteOptions {
  /** Refuse a borrowed rate quoted more than this many days before the requested day. */
  maxStaleDays?: number;
  /** Whose hand-entered rates apply; without it only provider rates are used. */
  workspaceId?: string;
}

const DAY_MS = 24 * 3600 * 1000;

/** Both null when the pair has no rate on any day. */
export type ConvertResult = { source: string } & (
  | { converted: number; rate: number }
  | { converted: null; rate: null }
);

@Injectable()
export class ExchangeRatesService {
  private readonly logger = new Logger(ExchangeRatesService.name);
  private readonly providers: ExchangeRateProviders;
  private readonly manualRates: ManualRates;
  private readonly storedRates: StoredRates;

  constructor(
    @InjectRepository(ExchangeRate)
    private readonly exchangeRateRepository: Repository<ExchangeRate>,
    @Inject(CACHE_MANAGER)
    cacheManager: Cache,
    private readonly configService: ConfigService,
    effects: EffectRuntime,
    @Optional()
    @InjectRepository(Transaction)
    private readonly transactionRepository?: Repository<Transaction>,
    @Optional()
    @InjectRepository(WorkspaceExchangeRate)
    private readonly workspaceRateRepository?: Repository<WorkspaceExchangeRate>,
    @Optional()
    @InjectRepository(Workspace)
    private readonly workspaceRepository?: Repository<Workspace>,
  ) {
    this.providers = new ExchangeRateProviders(
      exchangeRateRepository,
      cacheManager,
      effects,
      this.logger,
      this.configService.get<string>('EXCHANGE_RATE_API_KEY'),
    );
    this.manualRates = new ManualRates(cacheManager, workspaceRateRepository);
    this.storedRates = new StoredRates(exchangeRateRepository, cacheManager, this.logger);
  }

  /** The workspace's time zone, so "today" is the day its people see; UTC when it cannot be read. */
  async workspaceTimeZone(workspaceId: string): Promise<string> {
    if (!this.workspaceRepository) return 'UTC';
    return loadWorkspaceTimeZone(this.workspaceRepository, workspaceId).catch(() => 'UTC');
  }

  workspaceCurrency = (id: string, hard = false) =>
    loadCurrency(this.workspaceRepository, id, hard);

  /**
   * The rate, or NULL when the pair has none on any day. There is no 1:1
   * fallback (#787): a silent 1 turns 1,000 USD into 1,000 EUR, where a
   * missing rate can at least be reported to the user.
   */
  async getRateOrNull(
    from: string,
    to: string,
    date?: Date | string,
    workspaceId?: string,
  ): Promise<number | null> {
    const quote = await this.getRateQuote(from, to, date, { workspaceId });
    return quote ? quote.rate : null;
  }

  /**
   * The rate for `date`, or failing that the latest rate quoted on or before it.
   *
   * A rate from after the requested day is never used: converting a March
   * payment at a September rate would be silently wrong. `maxStaleDays` bounds
   * how far back the borrowed rate may be.
   */
  async getRateQuote(
    from: string,
    to: string,
    date?: Date | string,
    options: RateQuoteOptions = {},
  ): Promise<RateQuote | null> {
    const normalizedFrom = this.normalizeCurrencyCode(from);
    const normalizedTo = this.normalizeCurrencyCode(to);
    const rateDate =
      (await workspaceRateDay(date, options.workspaceId, id => this.workspaceTimeZone(id))) ??
      toDateOnly(date ?? new Date());

    if (normalizedFrom === normalizedTo) {
      return { rate: 1, rateDate, stale: false };
    }

    const manualWorkspace =
      options.workspaceId && (await this.manualRates.hasManualRates(options.workspaceId))
        ? options.workspaceId
        : null;
    if (manualWorkspace) {
      const manual = await this.manualRates.lookupManualRate(
        manualWorkspace,
        normalizedFrom,
        normalizedTo,
        rateDate,
      );
      if (manual !== null) {
        return { rate: manual, rateDate, stale: false };
      }
    }

    const stored = await this.storedRates.lookupStoredRate(normalizedFrom, normalizedTo, rateDate);
    if (stored !== null) {
      return { rate: stored, rateDate, stale: false };
    }

    // A day already known to be missing skips the network until the cache expires.
    const cachedFallback = await this.storedRates.lookupEarlierRateCached(
      normalizedFrom,
      normalizedTo,
      rateDate,
    );
    // No provider has published a day that has not begun in UTC: no request, the last rate stands in.
    const fetched =
      cachedFallback || rateDate > toDateOnly(new Date())
        ? null
        : await this.providers.fetchRate(normalizedFrom, normalizedTo, rateDate);
    if (fetched !== null) {
      return { rate: fetched, rateDate, stale: false };
    }

    const providerQuote =
      cachedFallback ??
      (await this.storedRates.lookupEarlierRate(normalizedFrom, normalizedTo, rateDate));
    const manualQuote = manualWorkspace
      ? await this.manualRates.findEarlierManualRate(
          manualWorkspace,
          normalizedFrom,
          normalizedTo,
          rateDate,
        )
      : null;
    // The closer of the two to the requested day.
    const quote = closestQuote([manualQuote, providerQuote]);
    if (!quote) return noRate(this, normalizedFrom, normalizedTo, rateDate, options.workspaceId);
    const ageDays = Math.round(
      (new Date(rateDate).getTime() - new Date(quote.rateDate).getTime()) / DAY_MS,
    );
    if (options.maxStaleDays !== undefined && ageDays > options.maxStaleDays) {
      return null;
    }
    return quote;
  }

  /**
   * The rates that apply to `from`→`to` across `fromDate`..`toDate`, ascending,
   * with the last quote before the window carried in as its opening value.
   *
   * A report that needs a rate for every day of a multi-year window cannot
   * afford `getRateQuote` per day — that is a cache read, two table reads and
   * possibly a network call each. This is two reads per source instead, and
   * the caller forward-fills between the points. The quote for `toDate` still
   * goes through `getRateQuote`, so today's figure stays as fresh as it is on
   * the single-day path.
   */
  async getRateCurve(
    from: string,
    to: string,
    fromDate: string,
    toDate: string,
    workspaceId?: string,
  ): Promise<RatePoint[]> {
    const normalizedFrom = this.normalizeCurrencyCode(from);
    const normalizedTo = this.normalizeCurrencyCode(to);
    if (normalizedFrom === normalizedTo) {
      return [{ date: fromDate, rate: 1 }];
    }

    const manual =
      workspaceId && (await this.manualRates.hasManualRates(workspaceId))
        ? { repository: this.workspaceRateRepository, workspaceId }
        : undefined;
    const quotes = await collectRateQuotes(
      this.exchangeRateRepository,
      manual,
      normalizedFrom,
      normalizedTo,
      toDate,
    );
    // The last day may only exist behind the network or the cache.
    const fresh = await this.getRateQuote(normalizedFrom, normalizedTo, toDate, { workspaceId });
    return foldRateCurve(quotes, fromDate, toDate, fresh?.rate ?? null);
  }

  /** See ManualRates.setManualRate. Without a date: today on the workspace's calendar, as lookups read it. */
  async setManualRate(
    workspaceId: string,
    from: string,
    to: string,
    rate: number,
    date?: Date | string,
  ): Promise<{ from: string; to: string; rate: number; rateDate: string }> {
    const normalizedFrom = this.normalizeCurrencyCode(from);
    const normalizedTo = this.normalizeCurrencyCode(to);
    const day =
      (await workspaceRateDay(date, workspaceId, id => this.workspaceTimeZone(id))) ?? date;
    return this.manualRates.setManualRate(workspaceId, normalizedFrom, normalizedTo, rate, day);
  }

  /**
   * Every currency the workspace's rows carry, with whether a rate to the
   * workspace currency exists. Totals that include a currency with none stay unknown.
   */
  async coverageForWorkspace(
    workspaceId: string,
    workspaceCurrency: string,
    sinceDays = 365,
  ): Promise<CurrencyCoverage[]> {
    if (!this.transactionRepository) return [];
    return currencyCoverage(this.transactionRepository, this, {
      workspaceId,
      target: this.normalizeCurrencyCode(workspaceCurrency),
      sinceDays,
      today: await clockToday(this.transactionRepository, workspaceId),
      normalize: code => this.normalizeCurrencyCode(code),
    });
  }

  /** `converted` and `rate` are null when the pair has no rate at all: never 1:1 (#787). */
  async convert(
    amount: number,
    from: string,
    to: string,
    date?: Date | string,
    workspaceId?: string,
  ): Promise<ConvertResult> {
    const rate = await this.getRateOrNull(from, to, date, workspaceId);
    const source = 'exchange-rates-service';
    return rate === null
      ? { converted: null, rate, source }
      : { converted: amount * rate, rate, source };
  }

  async bulkConvert(
    items: Array<{ amount: number; currency: string; date?: Date | string }>,
    targetCurrency: string,
    workspaceId?: string,
  ): Promise<ConvertResult[]> {
    return Promise.all(
      items.map(item =>
        this.convert(item.amount, item.currency, targetCurrency, item.date, workspaceId),
      ),
    );
  }

  fetchAndCacheRates(baseCurrency = 'USD'): Promise<void> {
    return this.providers.fetchAndCacheRates(baseCurrency);
  }

  /**
   * Accepts a string as well as a Date.
   *
   * TypeORM hands back a plain 'YYYY-MM-DD' string for a `type: 'date'` column,
   * never a Date — and Transaction.transactionDate is declared `Date`, so the
   * annotation lies and TypeScript could not catch it. Calling .toISOString()
   * on that string threw, and the whole transactions list came back 500 as soon
   * as a currency conversion was requested.
   */
  private normalizeCurrencyCode(currency: string): string {
    const normalized = currency.toUpperCase().trim();
    if (normalized === 'NIS' || normalized === '\u20aa') {
      return 'ILS';
    }
    return normalized;
  }
}
