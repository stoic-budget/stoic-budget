import type { MissingRate } from '../../contracts';
import { decimalFromMinor } from '../../contracts/money/amount';
import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { missingCodes, missingFromDays, noteMissing } from '../exchange-rates/missing-days';
import { rateOrNull } from '../exchange-rates/rate-lookup';

/**
 * A row's amount in euros, for a batch that is in euros: booked at the euro value of its own day,
 * with what it was in the text. Null when the day has no rate: the row is left out and named.
 */
export async function inEuros(
  rates: ExchangeRatesService,
  currency: string,
  originalMinor: number,
  date: string,
  workspaceId: string,
  /** Takes the day of a row left out: where a rate has to be set. */
  noRate: Map<string, string>,
  /** `EUR` when the workspace is in another currency: the gap then names it. */
  to?: string,
): Promise<{ amountMinor: number; suffix: string } | null> {
  if (currency === 'EUR') return { amountMinor: originalMinor, suffix: '' };
  const rate = await rateOrNull(rates, currency, 'EUR', workspaceId, date);
  if (rate === null) {
    noteMissing(noRate, currency, date, to);
    return null;
  }
  return {
    amountMinor: Math.round(originalMinor * rate),
    // DATEV amounts are hundredths whatever the currency.
    suffix: ` (${currency} ${decimalFromMinor(originalMinor, 2)})`,
  };
}

/** The currencies left out, and each with the first day a rate is missing for. */
export const rateGaps = (
  noRate: ReadonlyMap<string, string>,
): { foreignCurrencies: string[]; missing: MissingRate[] } => ({
  foreignCurrencies: missingCodes(noRate).sort(),
  missing: missingFromDays(noRate),
});
