import { logGap } from '../../common/utils/gap-log';
import type { ExchangeRatesService, RateQuote } from './exchange-rates.service';

/**
 * `target` when it is not the workspace currency, for the gap that has to name it; undefined when
 * it is, or when the workspace's currency cannot be read.
 */
export async function foreignTarget(
  rates: Pick<ExchangeRatesService, 'workspaceCurrency'>,
  target: string,
  workspaceId: string,
): Promise<string | undefined> {
  const own = await rates?.workspaceCurrency?.(workspaceId);
  const code = target.toUpperCase();
  return own && own.trim().toUpperCase() !== code ? code : undefined;
}

/** No rate for the day: noted for the response's `missing`, and answered as null. */
export async function noRate(
  rates: Pick<ExchangeRatesService, 'workspaceCurrency'>,
  from: string,
  to: string,
  day: string,
  workspaceId: string | undefined,
): Promise<null> {
  logGap(from, day, workspaceId ? await foreignTarget(rates, to, workspaceId) : undefined);
  return null;
}

/** The rate on a day (today's without one), or null when the pair has none: the one way other modules ask. */
export const rateOrNull = (
  rates: Pick<ExchangeRatesService, 'getRateOrNull'>,
  from: string,
  to: string,
  workspaceId: string,
  on?: string | Date,
): Promise<number | null> => rates.getRateOrNull(from, to, on, workspaceId);

/** `rateOrNull` with the day the rate is from, for a caller that has to say which rate it used. */
export const quoteOrNull = (
  rates: Pick<ExchangeRatesService, 'getRateQuote'>,
  from: string,
  to: string,
  workspaceId: string,
  on?: string | Date,
): Promise<RateQuote | null> => rates.getRateQuote(from, to, on, { workspaceId });

/** A row's rate on its day: 1 for the same or no currency; null without a rate or a rate source. */
export async function rateOnDay(
  rates: Pick<ExchangeRatesService, 'getRateOrNull'> | undefined,
  from: string,
  to: string,
  day: Date,
  workspaceId: string,
): Promise<number | null> {
  if (!from || from.toUpperCase() === to.toUpperCase()) return 1;
  if (!rates) return null;
  return rateOrNull(rates, from.toUpperCase(), to.toUpperCase(), workspaceId, day).catch(
    () => null,
  );
}

/**
 * `amount` in `to` at the rate of `on` (today's without a day), or null when the pair has no rate:
 * never the amount itself. Zero and the same currency need no rate. The one amount-level
 * conversion for modules that hold a single amount; rows by day use the day converter.
 */
export async function convertOrNull(
  rates: Pick<ExchangeRatesService, 'getRateOrNull'>,
  amount: number,
  from: string | null | undefined,
  to: string,
  workspaceId: string,
  on?: string | Date | null,
): Promise<number | null> {
  if (!Number.isFinite(amount) || amount === 0) return 0;
  const source = (from || to).toUpperCase();
  if (source === to) return amount;
  const rate = await rateOrNull(rates, source, to, workspaceId, on ?? undefined);
  return rate === null ? null : amount * rate;
}
