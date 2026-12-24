import { logGap } from '../../common/utils/gap-log';
import type { MissingRate } from '../../contracts';
import type { ExchangeRatesService } from './exchange-rates.service';
import { gapOf } from './missing-days';
import { foreignTarget } from './rate-lookup';

/** An amount per currency code, before conversion. */
export type CurrencyAmounts = Map<string, number>;

/**
 * Upper-cased and trimmed, but otherwise as stored: a code that is not ISO is
 * reported as missing a rate rather than silently read as another currency.
 */
export function normalizeCurrencyCode(currency: string | null | undefined): string {
  return String(currency || '')
    .trim()
    .toUpperCase();
}

export function addAmount(amounts: CurrencyAmounts, currency: string, amount: number): void {
  amounts.set(currency, (amounts.get(currency) ?? 0) + amount);
}

/**
 * Converts amounts in several currencies into one target currency, at the rate
 * of a given day.
 *
 * Rates are loaded up front, one lookup per (currency, day), so that report
 * code can convert synchronously. A currency without a rate is not guessed at
 * 1:1: its amount is left out and the currency is listed in `missing`, for the
 * report to say so.
 */
export class CurrencyConverter {
  private constructor(
    readonly target: string,
    private readonly rates: Map<string, number | null>,
    /** Days before a currency's first quote, at that quote: see `withFirstQuoteCarriedBack`. */
    private readonly beforeFirstQuote = new Map<string, number>(),
    private readonly carryBack = false,
    private readonly missingCurrencies = new Set<string>(),
    /** The earliest day each left-out currency was asked for: where a manual rate must start. */
    private readonly missingFirstDays = new Map<string, string>(),
    /** The latest such day: whether a window of days had a currency left out. */
    private readonly missingLastDays = new Map<string, string>(),
    /** The workspace currency, when `target` is another one: each gap then names `target`. */
    private readonly otherTarget?: string,
  ) {}

  static async load(
    exchangeRates: ExchangeRatesService,
    target: string,
    needed: Array<{ currency: string; date: string }>,
    workspaceId: string,
  ): Promise<CurrencyConverter> {
    const rates = new Map<string, number | null>();
    for (const { currency, date } of needed) {
      const key = rateKey(currency, date);
      if (currency === target || rates.has(key)) {
        continue;
      }
      rates.set(
        key,
        /^[A-Z]{3}$/.test(currency)
          ? await exchangeRates.getRateOrNull(currency, target, date, workspaceId)
          : null,
      );
    }
    return new CurrencyConverter(
      target,
      rates,
      undefined,
      false,
      undefined,
      undefined,
      undefined,
      await foreignTarget(exchangeRates, target, workspaceId),
    );
  }

  /**
   * The same map, but filled from one rate curve per currency instead of one
   * lookup per day. `dates` must be ascending; use this for a long daily
   * series, where `load` would make thousands of round trips, and `load` for
   * the handful of days a single report date needs.
   */
  static async loadRange(
    exchangeRates: ExchangeRatesService,
    target: string,
    currencies: string[],
    dates: string[],
    workspaceId: string,
  ): Promise<CurrencyConverter> {
    const rates = new Map<string, number | null>();
    const beforeFirstQuote = new Map<string, number>();
    if (dates.length === 0) {
      return new CurrencyConverter(target, rates);
    }

    const from = dates[0];
    const to = dates[dates.length - 1];
    for (const currency of new Set(currencies)) {
      if (currency === target) {
        continue;
      }
      const curve = /^[A-Z]{3}$/.test(currency)
        ? await exchangeRates.getRateCurve(currency, target, from, to, workspaceId)
        : [];
      // One walk down both ascending lists: each day takes the latest quote
      // on or before it, which is the forward fill `getRateQuote` does too.
      let index = -1;
      for (const date of dates) {
        while (index + 1 < curve.length && curve[index + 1].date <= date) {
          index += 1;
        }
        rates.set(rateKey(currency, date), index >= 0 ? curve[index].rate : null);
      }
      carryFirstQuote(beforeFirstQuote, currency, dates, curve);
    }

    return new CurrencyConverter(
      target,
      rates,
      beforeFirstQuote,
      false,
      undefined,
      undefined,
      undefined,
      await foreignTarget(exchangeRates, target, workspaceId),
    );
  }

  /**
   * The same rates, but a day before a currency's first quote takes that
   * quote instead of none. Only for a balance held across the days, such as
   * net worth: an amount that was already there did not appear from nothing
   * on the day a rate was first stored. A flow on such a day keeps no rate,
   * so convert flows with the converter this was made from. Both report
   * into the same `missing`. A carried quote is a rate found, as a later day
   * reads the latest earlier quote: the amount is counted, so its currency is
   * not named in `missing`.
   */
  withFirstQuoteCarriedBack(): CurrencyConverter {
    return new CurrencyConverter(
      this.target,
      this.rates,
      this.beforeFirstQuote,
      true,
      this.missingCurrencies,
      this.missingFirstDays,
      this.missingLastDays,
      this.otherTarget,
    );
  }

  /** `amount` in the target currency; 0 when no rate was found. */
  convert(amount: number, currency: string, date: string): number {
    if (currency === this.target || amount === 0) {
      return amount;
    }
    const key = rateKey(currency, date);
    const carried = this.carryBack ? this.beforeFirstQuote.get(key) : undefined;
    if (carried !== undefined) {
      return amount * carried;
    }
    const rate = this.rates.get(key);
    if (rate === null || rate === undefined) {
      this.noteMissing(currency, date);
      return 0;
    }
    return amount * rate;
  }

  /** Whether `convert` finds a rate for `currency` on `date` (a zero amount or the target needs none). */
  hasRate(currency: string, date: string): boolean {
    if (currency === this.target) return true;
    const key = rateKey(currency, date);
    return (
      (this.carryBack && this.beforeFirstQuote.get(key) !== undefined) ||
      (this.rates.get(key) ?? null) !== null
    );
  }

  /** `convertAll`, or null when one of the amounts has no rate: a part left out is never a sum. */
  convertAllOrNull(amounts: CurrencyAmounts, date: string): number | null {
    const total = this.convertAll(amounts, date);
    const rated = [...amounts].every(
      ([currency, amount]) => amount === 0 || this.hasRate(currency, date),
    );
    return rated ? total : null;
  }

  convertAll(amounts: CurrencyAmounts, date: string): number {
    let total = 0;
    for (const [currency, amount] of amounts) {
      total += this.convert(amount, currency, date);
    }
    return total;
  }

  private noteMissing(currency: string, date: string): void {
    this.missingCurrencies.add(currency);
    logGap(currency, date, this.otherTarget);
    const first = this.missingFirstDays.get(currency);
    if (first === undefined || date < first) this.missingFirstDays.set(currency, date);
    const last = this.missingLastDays.get(currency);
    if (last === undefined || date > last) this.missingLastDays.set(currency, date);
  }

  /** `missing`, each with the earliest day it was asked for: a manual rate from that day covers it. */
  get missingFrom(): MissingRate[] {
    return this.missingSince('');
  }

  /**
   * `missingFrom`, but only the currencies left out on `day` or later: the gaps a window starting
   * on `day` shows. A day before it, asked for only to look further back, names nothing.
   */
  missingSince(day: string): MissingRate[] {
    return this.missing
      .filter(currency => (this.missingLastDays.get(currency) as string) >= day)
      .map(currency =>
        gapOf(currency, this.missingFirstDays.get(currency) as string, this.otherTarget),
      );
  }

  /** Currencies whose amounts were counted as 0 for want of any rate, sorted: those make a dash. */
  get leftOut(): string[] {
    return this.missing;
  }

  /** Currencies whose amounts were left out for want of a rate, sorted. */
  get missing(): string[] {
    return [...this.missingCurrencies].sort();
  }
}

/** Each of `dates` before the curve's first quote, at that quote. */
function carryFirstQuote(
  into: Map<string, number>,
  currency: string,
  dates: string[],
  curve: Array<{ date: string; rate: number }>,
): void {
  const first = curve[0];
  for (const date of dates) {
    if (!first || date >= first.date) {
      return;
    }
    into.set(rateKey(currency, date), first.rate);
  }
}

function rateKey(currency: string, date: string): string {
  return `${currency}:${date}`;
}
