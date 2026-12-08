import type { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';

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
): Promise<{ amountMinor: number; suffix: string } | null> {
  if (currency === 'EUR') return { amountMinor: originalMinor, suffix: '' };
  const rate = await rates.getRateOrNull(currency, 'EUR', date, workspaceId);
  if (rate === null) return null;
  return {
    amountMinor: Math.round(originalMinor * rate),
    suffix: ` (${currency} ${(originalMinor / 100).toFixed(2)})`,
  };
}
