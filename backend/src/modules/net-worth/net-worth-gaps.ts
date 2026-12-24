import type { MissingRate } from '../../contracts';
import type { CurrencyConverter } from '../exchange-rates/currency-converter';
import { earliestMissing } from '../exchange-rates/missing-days';

/**
 * What the page names as missing: each currency an amount on a day from `from` on was left out
 * for, with the day to rate it from. A day before the window was read only for the all-time high,
 * which a gap there hides on its own; a carried first quote is a rate and names nothing.
 */
export function netWorthGaps(
  converter: Pick<CurrencyConverter, 'missingSince'>,
  from: string,
  ...parts: MissingRate[][]
): { missingRates: string[]; missing: MissingRate[] } {
  const missing = earliestMissing(converter.missingSince(from), ...parts);
  return { missingRates: [...new Set(missing.map(gap => gap.currency))].sort(), missing };
}
