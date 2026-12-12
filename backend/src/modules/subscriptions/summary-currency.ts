import { rateGaps } from '../../common/utils/rate-gaps';

// What a subscription with no currency of its own is in.
export { ownCurrency } from '../exchange-rates/own-currency';

import { todayDateFor } from '../exchange-rates/day-converter';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { rateOrNull } from '../exchange-rates/rate-lookup';

/**
 * Converts the summary's amounts to the workspace currency at today's rate
 * and notes each currency that had none: a total that added one is null
 * (`known`), and the page names the currencies so a rate can be added.
 */
export function summaryConverter(
  rates: ExchangeRatesService,
  workspaceCurrency: string | undefined,
  workspaceId: string,
) {
  const gaps = rateGaps();
  const convert = async (amount: number, currency: string): Promise<number> => {
    if (!(amount && workspaceCurrency) || currency.toUpperCase() === workspaceCurrency)
      return amount;
    const today = await todayDateFor(rates, workspaceId);
    const rate = await rateOrNull(rates, currency, workspaceCurrency, workspaceId, today);
    if (rate !== null) return amount * rate;
    gaps.note(currency, today);
    return amount;
  };
  return { convert, missingRates: gaps.report, known: gaps.known, isMissing: gaps.isMissing };
}
