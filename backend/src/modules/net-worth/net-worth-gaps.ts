import type { MissingRate } from '../../contracts';
import type { CurrencyConverter } from '../exchange-rates/currency-converter';
import { earliestMissing } from '../exchange-rates/missing-days';

/**
 * What the page says about rates, each beside the figure it is about. `converter` valued the
 * lines day by day; `computed` (by line code) and `holdings` are gaps found before it. Of those,
 * a computed line not among the counted `leaves` and a gap that starts after `to` name nothing:
 * no figure shown holds them.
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
  to: string,
  leaves: ReadonlyArray<{ code: string }>,
  computed: ReadonlyMap<string, MissingRate[]>,
  holdings: readonly MissingRate[],
): {
  missingRates: string[];
  missing: MissingRate[];
  allTimeHighMissing: MissingRate[];
  firstQuoteCarried: Array<{ currency: string; firstQuote: string }>;
} {
  const counted = [...leaves.flatMap(leaf => computed.get(leaf.code) ?? []), ...holdings];
  const shown = counted.filter(gap => gap.firstDay <= to);
  const missing = earliestMissing(converter.missingSince(from), shown);
  return {
    missingRates: [...new Set(missing.map(gap => gap.currency))].sort(),
    missing,
    // A currency the headline already names is said once, there.
    allTimeHighMissing: earliestMissing(converter.missingFrom, shown).filter(
      gap => gap.firstDay < from && !missing.some(named => named.currency === gap.currency),
    ),
    firstQuoteCarried: converter.carriedSince(from),
  };
}
