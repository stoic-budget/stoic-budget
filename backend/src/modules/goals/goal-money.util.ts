import { appDefaultCurrency, currencyOrOwn } from '../../common/utils/currency.util';
import { roundToScale } from '../../common/utils/money.util';
import type { GoalAccount } from '../../contracts';
import { minorUnitsOf } from '../../contracts/common/currency-minor-units';
import type { MissingRate } from '../../contracts/money/rated';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { gapOf } from '../exchange-rates/missing-days';
import { rateOrNull } from '../exchange-rates/rate-lookup';
/**
 * Money helpers shared by the goal read models.
 *
 * Both the flow tree and the savings plan sum rows that may each carry their
 * own currency, and both have to land on the workspace currency. Keeping one
 * copy of the conversion means the two screens cannot disagree about what a
 * EUR deposit is worth.
 */

/**
 * What to rate for a followed account whose saved amount is unknown: the currencies of its
 * unconverted rows, or the account's own when only its rate to the goal's is missing.
 */
export function accountGaps(
  account: GoalAccount | null | undefined,
  day: string,
  goalCurrency: string,
  workspaceCurrency: string,
): MissingRate[] {
  if (account?.status !== 'no_rate') return [];
  // Rows of the account lack a rate into the account's currency; with none, the account's
  // balance lacks one into the goal's.
  const into = (account.unconvertedCurrencies ? account.currency : goalCurrency).toUpperCase();
  const codes = account.unconvertedCurrencies ?? [account.currency];
  return codes.map(code =>
    gapOf(code.toUpperCase(), day, into === workspaceCurrency.toUpperCase() ? undefined : into),
  );
}

/** Falls back rather than throwing: a bad code must not lose the amount. */
export function normalizeCurrency(currency: string | null | undefined): string {
  return currencyOrOwn(currency, appDefaultCurrency());
}

/** The smallest amount people pay in a currency: a cent, but a whole yen, though both are stored in hundredths. */
export const smallestPayment = (currency: string): number => 10 ** -minorUnitsOf(currency);

export function toNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function toDateOnly(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/**
 * One rate lookup per distinct source currency rather than one per row. A
 * currency with no rate to `target` is left out of the map, so `convertWith`
 * drops its amounts instead of reading 500 UAH as 500 USD; `getRate` would
 * hand back 1:1 for it.
 */
export async function buildRateMap(
  exchangeRates: ExchangeRatesService,
  currencies: string[],
  target: string,
  workspaceId: string,
): Promise<Map<string, number>> {
  const rates = new Map<string, number>([[normalizeCurrency(target), 1]]);
  await addMissingRates(exchangeRates, rates, currencies, target, workspaceId);
  return rates;
}

/** Looks up the currencies `rates` does not know yet, for rows read after the map was built. */
export async function addMissingRates(
  exchangeRates: ExchangeRatesService,
  rates: Map<string, number>,
  currencies: string[],
  target: string,
  workspaceId: string,
): Promise<void> {
  const to = normalizeCurrency(target);
  for (const source of new Set(currencies.map(normalizeCurrency))) {
    if (rates.has(source)) {
      continue;
    }
    if (source === to) {
      rates.set(source, 1);
      continue;
    }
    const rate = await rateOrNull(exchangeRates, source, to, workspaceId).catch(() => null);
    if (rate !== null) {
      rates.set(source, rate);
    }
  }
}

/** The currencies (normalized, sorted) `rates` has no rate for: what `convertWith` would drop. */
export function ratesMissing(rates: Map<string, number>, currencies: string[]): string[] {
  return [...new Set(currencies.map(normalizeCurrency))].filter(code => !rates.has(code)).sort();
}

/**
 * Converts with a map built by `buildRateMap`. A currency the map has no rate
 * for gives 0, which is NOT a figure: a caller that sums or shows the result
 * must name the gap first with `ratesMissing` (and answer unknown), or use
 * `convertStrict` from `insights/analyzers/unrated-rows`, which throws instead.
 */
export function convertWith(
  rates: Map<string, number>,
  amount: string | number | null | undefined,
  from: string,
): number {
  const rate = rates.get(normalizeCurrency(from));
  return rate === undefined ? 0 : toNumber(amount) * rate;
}

/**
 * What a goal has saved and has left, in its own currency and to its decimals
 * (the fils of KWD), so every page shows the goal list's figures (#2158).
 * Unknown progress (`saved` null) has neither.
 */
export function savedFigures(saved: number | null, target: number, currency: string) {
  return {
    currentAmount: saved === null ? null : roundToScale(saved, currency),
    remaining: saved === null ? null : roundToScale(Math.max(target - saved, 0), currency),
  };
}
