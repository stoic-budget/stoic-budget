import { currencyOrOwn } from '../../common/utils/currency.util';
import { rateGaps } from '../../common/utils/rate-gaps';
import { todayInZone } from '../../common/utils/workspace-time-zone.util';
import { parseDay } from '../../contracts/money/day';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { rateOrNull } from '../exchange-rates/rate-lookup';

/**
 * Converts the bills summary into the workspace currency, one lookup per currency and day. A
 * currency with no rate is named, and every figure that added one is `null`: never a face-value
 * sum (#787).
 */
export function summaryRates(
  rates: Pick<ExchangeRatesService, 'getRateOrNull' | 'workspaceTimeZone'>,
  targetCurrency: string,
  workspaceId: string,
) {
  const cache = new Map<string, Promise<number | null>>();
  const gaps = rateGaps();
  /** The amount in the workspace currency, or null when there is no rate for that day. */
  const convert = async (
    amount: number,
    sourceCurrency: string | null | undefined,
    day?: Date,
  ): Promise<number | null> => {
    if (!Number.isFinite(amount) || amount === 0) return 0;
    const source = currencyOrOwn(sourceCurrency, targetCurrency);
    if (source === targetCurrency) return amount;
    const key = `${source}:${day?.toISOString().slice(0, 10) ?? ''}`;
    if (!cache.has(key))
      cache.set(key, rateOrNull(rates, source, targetCurrency, workspaceId, day));
    const rate = await cache.get(key);
    if (rate !== null && rate !== undefined) return amount * rate;
    gaps.note(
      source,
      day ?? parseDay(todayInZone((await rates.workspaceTimeZone?.(workspaceId)) ?? 'UTC')),
    );
    return null;
  };
  /** A running total that becomes null once one part has no rate. */
  const sum = () => {
    let total: number | null = 0;
    return {
      add(part: number | null): void {
        total = total === null || part === null ? null : total + part;
      },
      value: (): number | null => total,
    };
  };
  /** Of these currencies, the ones that really were converted: not those without a rate. */
  const rated = (currencies: Iterable<string>): string[] =>
    [...currencies].filter(currency => !gaps.isMissing(currency)).sort();
  return { convert, sum, missingRates: gaps.report, rated };
}
