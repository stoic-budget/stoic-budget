import { AsyncLocalStorage } from 'node:async_hooks';
import {
  appDefaultCurrency,
  beginMissingRates,
  withLeftOutRates,
  withMissingRates,
} from '../../common/utils/currency.util';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { rateOrNull } from '../exchange-rates/rate-lookup';
/** A three-letter code in upper case; the fallback (the installation default) when there is none. */
export function normalizeCurrency(
  currency: string | null | undefined,
  fallback: string = appDefaultCurrency(),
): string {
  const normalized = String(currency || '')
    .trim()
    .toUpperCase();
  return /^[A-Z]{3}$/.test(normalized) ? normalized : fallback;
}

/**
 * The forecast's amounts in the workspace currency at today's rate. A
 * currency with no rate is noted for the forecast being computed, which then
 * answers unknown (null figures and `missingRates`), never a sum without it.
 * The notes follow the call, not the workspace: each forecast, even two of
 * one workspace at once, keeps its own (async context), and nothing is left
 * behind when one fails.
 */
export class ForecastRates {
  private readonly unrated = new AsyncLocalStorage<Set<string>>();

  constructor(private readonly rates: Pick<ExchangeRatesService, 'getRateOrNull'>) {}

  /**
   * Starts this call's notes; what it awaits from here on writes to them,
   * the dashboard's commitments too (bills and subscriptions, #787).
   */
  begin(): void {
    this.unrated.enterWith(new Set());
    beginMissingRates();
  }

  async convert(
    amount: number,
    from: string | null | undefined,
    to: string,
    workspaceId: string,
  ): Promise<number> {
    if (!Number.isFinite(amount) || amount === 0) return 0;
    // No code: the workspace's. A code that is not a currency stays itself and has no rate.
    const source =
      String(from ?? '')
        .trim()
        .toUpperCase() || to;
    if (source === to) return amount;
    const rate = await rateOrNull(this.rates, source, to, workspaceId);
    if (rate !== null) return amount * rate;
    this.unrated.getStore()?.add(source);
    return amount;
  }

  /** Notes a currency that has no rate, as found by something that did not convert here. */
  note(currency: string): void {
    this.unrated.getStore()?.add(normalizeCurrency(currency));
  }

  /** Whether this call found no rate for `currency`. */
  noted(currency: string | null | undefined): boolean {
    return (
      this.unrated.getStore()?.has(
        String(currency ?? '')
          .trim()
          .toUpperCase(),
      ) ?? false
    );
  }

  /** The currencies this call found without a rate since `begin`, or nothing. */
  finish(): { missingRates?: string[] } {
    // Face-value notes and amounts left out for want of a rate both make the forecast unknown.
    const missing = withLeftOutRates(withMissingRates([...(this.unrated.getStore() ?? [])]));
    return missing.length ? { missingRates: missing } : {};
  }
}

/** The money core's rounding, under the name this module's callers use. */
export { roundToScale as round } from '../../common/utils/money.util';

export { unknownWhenUnrated } from './forecast-unknown';
