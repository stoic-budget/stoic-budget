import type { MissingRate } from '../../contracts';
import type { CurrencyConverter } from '../exchange-rates/currency-converter';
import { earliestMissing } from '../exchange-rates/missing-days';

/**
 * What the page says about rates, each beside the figure it is about. `converter` valued the
 * lines day by day; `parts` are the computed lines' and the holdings' gaps.
 *
 * - `missingRates` / `missing`: currencies an amount from `from` on was left out of the headline
 *   figures for (current, change, the chart), with the day to rate each from.
 * - `allTimeHighMissing`: gaps only before the window, read only for the all-time high, which a
 *   gap leaves unknown. One also in the window is named in `missing` alone.
 * - `firstQuoteCarried`: currencies valued in the window at a first quote stored later.
 */
export function netWorthGaps(
  converter: Pick<CurrencyConverter, 'missingSince' | 'missingFrom' | 'carriedSince'>,
  from: string,
  ...parts: MissingRate[][]
): {
  missingRates: string[];
  missing: MissingRate[];
  allTimeHighMissing: MissingRate[];
  firstQuoteCarried: Array<{ currency: string; firstQuote: string }>;
} {
  const missing = earliestMissing(converter.missingSince(from), ...parts);
  return {
    missingRates: [...new Set(missing.map(gap => gap.currency))].sort(),
    missing,
    // A currency the headline already names is said once, there.
    allTimeHighMissing: earliestMissing(converter.missingFrom, ...parts).filter(
      gap => gap.firstDay < from && !missing.some(named => named.currency === gap.currency),
    ),
    firstQuoteCarried: converter.carriedSince(from),
  };
}
