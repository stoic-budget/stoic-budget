import type { Cache } from 'cache-manager';
import type { Repository } from 'typeorm';
import { WorkspaceExchangeRate } from '../../entities/workspace-exchange-rate.entity';
import { toDateOnly } from './exchange-rate-day';
import { nearestStoredQuote } from './exchange-rate-nearest';
import type { RateQuote } from './exchange-rates.service';

const FALLBACK_CACHE_TTL_MS = 3600 * 1000;

/** Rates a workspace entered by hand: written, counted and read here. */
export class ManualRates {
  constructor(
    private readonly cacheManager: Cache,
    private readonly workspaceRateRepository: Repository<WorkspaceExchangeRate> | undefined,
  ) {}

  /**
   * A rate a workspace entered by hand for one day. It wins over the provider
   * for that day and is lent to later days without a rate, in that workspace
   * only. The same day entered for the reverse pair is replaced, so a pair has
   * one hand-entered rate per day.
   */
  async setManualRate(
    workspaceId: string,
    normalizedFrom: string,
    normalizedTo: string,
    rate: number,
    date?: Date | string,
  ): Promise<{ from: string; to: string; rate: number; rateDate: string }> {
    if (!this.workspaceRateRepository) {
      throw new Error('Workspace exchange rates are not available');
    }
    const rateDate = toDateOnly(date ?? new Date());
    await this.workspaceRateRepository.delete({
      workspaceId,
      baseCurrency: normalizedTo,
      targetCurrency: normalizedFrom,
      rateDate: new Date(rateDate),
    });
    await this.workspaceRateRepository.upsert(
      {
        workspaceId,
        baseCurrency: normalizedFrom,
        targetCurrency: normalizedTo,
        rate,
        rateDate: new Date(rateDate),
      },
      ['workspaceId', 'baseCurrency', 'targetCurrency', 'rateDate'],
    );
    await this.cacheManager.del(this.manualCountCacheKey(workspaceId));
    // Cached reports hold the figures (or the dash) from before this rate: start them over.
    await this.cacheManager.set(`reports:version:${workspaceId}`, Date.now().toString(), 0);
    return { from: normalizedFrom, to: normalizedTo, rate, rateDate };
  }

  private manualCountCacheKey(workspaceId: string): string {
    return `exchange_rate_manual_count:${workspaceId}`;
  }

  /** Most workspaces never enter a rate; this keeps their lookups off the table. */
  async hasManualRates(workspaceId: string): Promise<boolean> {
    if (!this.workspaceRateRepository) {
      return false;
    }
    const key = this.manualCountCacheKey(workspaceId);
    const cached = await this.cacheManager.get<number>(key);
    if (cached !== null && cached !== undefined) {
      return cached > 0;
    }
    const count = await this.workspaceRateRepository.count({ where: { workspaceId } });
    await this.cacheManager.set(key, count, FALLBACK_CACHE_TTL_MS);
    return count > 0;
  }

  async lookupManualRate(
    workspaceId: string,
    normalizedFrom: string,
    normalizedTo: string,
    rateDate: string,
  ): Promise<number | null> {
    const repository = this.workspaceRateRepository as Repository<WorkspaceExchangeRate>;
    const day = new Date(rateDate);
    const direct = await repository.findOne({
      where: {
        workspaceId,
        baseCurrency: normalizedFrom,
        targetCurrency: normalizedTo,
        rateDate: day,
      },
    });
    const directRate = Number(direct?.rate);
    if (direct && Number.isFinite(directRate) && directRate > 0) {
      return directRate;
    }
    const reverse = await repository.findOne({
      where: {
        workspaceId,
        baseCurrency: normalizedTo,
        targetCurrency: normalizedFrom,
        rateDate: day,
      },
    });
    const reverseRate = Number(reverse?.rate);
    return reverse && Number.isFinite(reverseRate) && reverseRate > 0 ? 1 / reverseRate : null;
  }

  findEarlierManualRate(
    workspaceId: string,
    normalizedFrom: string,
    normalizedTo: string,
    rateDate: string,
  ): Promise<RateQuote | null> {
    const repository = this.workspaceRateRepository as Repository<WorkspaceExchangeRate>;
    const pair = { from: normalizedFrom, to: normalizedTo };
    return nearestStoredQuote(repository, { workspaceId }, pair, rateDate);
  }
}
