import type { MissingRate } from '../../contracts';
import type { CurrencyConverter } from '../exchange-rates/currency-converter';
import { earliestMissing } from '../exchange-rates/missing-days';

/** What the page names as missing: every currency, and the day to rate those that blank a figure. */
export function netWorthGaps(
  converter: Pick<CurrencyConverter, 'missing' | 'missingFrom'>,
  ...parts: MissingRate[][]
): { missingRates: string[]; missing: MissingRate[] } {
  const missing = earliestMissing(converter.missingFrom, ...parts);
  return {
    missingRates: [...new Set([...converter.missing, ...missing.map(gap => gap.currency)])].sort(),
    missing,
  };
}
